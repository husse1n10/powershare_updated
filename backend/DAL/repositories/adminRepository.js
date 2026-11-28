'use strict';
const {query,queryOne,transaction}=require('../database/connection');

async function getSettingValue(key){const row=await queryOne('SELECT setting_value FROM platform_settings WHERE setting_key=?',[key]);return row?.setting_value??null;}
const dueFields=`pfc.subscriber_count - pfc.received_subscriber_count AS pending_subscriber_count,
  pfc.expected_amount_usd - pfc.received_amount_usd AS pending_amount_usd`;

async function syncPlatformFeeCollections({month,year,start,end},fee){
  await transaction(async conn=>{
    // Keep the month's rate once a receipt has been recorded. The upsert also
    // locks each collection row while its pending subscriber count is updated.
    await conn.execute(`INSERT INTO platform_fee_collections(owner_id,month,year,fee_per_subscriber_usd)
      SELECT id,?,?,? FROM generator_owners ORDER BY id
      ON DUPLICATE KEY UPDATE fee_per_subscriber_usd=IF(received_at IS NULL AND received_subscriber_count=0
        AND received_amount_usd=0 AND status='pending',VALUES(fee_per_subscriber_usd),fee_per_subscriber_usd)`,
      [month,year,fee]);
    await conn.execute(`UPDATE platform_fee_collections pfc
      LEFT JOIN (
        SELECT collection.id,COUNT(DISTINCT s.subscriber_id) pending_count
        FROM platform_fee_collections collection
        JOIN subscriptions s ON s.owner_id=collection.owner_id AND s.start_date<=? AND (s.end_date IS NULL OR s.end_date>=?)
        LEFT JOIN platform_fee_received_subscribers paid ON paid.collection_id=collection.id AND paid.subscriber_id=s.subscriber_id
        WHERE collection.month=? AND collection.year=? AND paid.subscriber_id IS NULL
        GROUP BY collection.id
      ) due ON due.id=pfc.id
      SET pfc.subscriber_count=pfc.received_subscriber_count+COALESCE(due.pending_count,0),
          pfc.expected_amount_usd=pfc.received_amount_usd+COALESCE(due.pending_count,0)*pfc.fee_per_subscriber_usd,
          pfc.status=IF(COALESCE(due.pending_count,0)=0 AND (pfc.received_at IS NOT NULL
            OR pfc.received_subscriber_count>0 OR pfc.received_amount_usd>0 OR pfc.status='received'),'received','pending')
      WHERE pfc.month=? AND pfc.year=?`,[end,start,month,year,month,year]);
  });
}
async function platformFeeSnapshot(month,year){
  const [rows,totals]=await Promise.all([
    query(`SELECT pfc.*,${dueFields},go.business_name,u.full_name owner_name,u.phone owner_phone,cu.full_name confirmed_by_name
      FROM platform_fee_collections pfc JOIN generator_owners go ON go.id=pfc.owner_id JOIN users u ON u.id=go.user_id
      LEFT JOIN users cu ON cu.id=pfc.confirmed_by WHERE pfc.month=? AND pfc.year=?
      ORDER BY pfc.expected_amount_usd DESC,u.full_name`,[month,year]),
    queryOne(`SELECT COALESCE(SUM(expected_amount_usd),0) total_amount_usd,
      COALESCE(SUM(received_amount_usd),0) collected_amount_usd,
      COALESCE(SUM(expected_amount_usd-received_amount_usd),0) pending_amount_usd
      FROM platform_fee_collections WHERE month=? AND year=?`,[month,year])
  ]);
  return {rows,totals:{total_amount_usd:Number(totals?.total_amount_usd||0),collected_amount_usd:Number(totals?.collected_amount_usd||0),pending_amount_usd:Number(totals?.pending_amount_usd||0)}};
}
async function confirmPlatformFee(id,userId,confirmation){
  return transaction(async conn=>{
    const [[current]]=await conn.execute(`SELECT owner_id,received_subscriber_count,
      STR_TO_DATE(CONCAT(year,'-',LPAD(month,2,'0'),'-01'),'%Y-%m-%d') AS period_start,
      LAST_DAY(STR_TO_DATE(CONCAT(year,'-',LPAD(month,2,'0'),'-01'),'%Y-%m-%d')) AS period_end
      FROM platform_fee_collections WHERE id=? FOR UPDATE`,[id]);
    if(!current)return null;
    if(current.received_subscriber_count!==confirmation.received_subscriber_count)return {stale:true};

    const [pending]=await conn.execute(`SELECT DISTINCT s.subscriber_id FROM subscriptions s
      LEFT JOIN platform_fee_received_subscribers paid ON paid.collection_id=? AND paid.subscriber_id=s.subscriber_id
      WHERE s.owner_id=? AND s.start_date<=? AND (s.end_date IS NULL OR s.end_date>=?) AND paid.subscriber_id IS NULL`,
      [id,current.owner_id,current.period_end,current.period_start]);
    if(!pending.length||pending.length!==confirmation.pending_subscriber_count)return {stale:true};

    const count=current.received_subscriber_count+pending.length;
    const amount=confirmation.pending_amount_usd;
    const [updated]=await conn.execute(`UPDATE platform_fee_collections
      SET subscriber_count=?,expected_amount_usd=received_amount_usd+CAST(? AS DECIMAL(12,4)),
          received_subscriber_count=?,received_amount_usd=received_amount_usd+CAST(? AS DECIMAL(12,4)),
          status='received',received_at=NOW(),confirmed_by=?,notes=?
      WHERE id=? AND fee_per_subscriber_usd*?=CAST(? AS DECIMAL(12,4))`,
      [count,amount,count,amount,userId,confirmation.notes||null,id,pending.length,amount]);
    if(updated.affectedRows!==1)return {stale:true};

    for(let offset=0;offset<pending.length;offset+=500){
      await conn.query('INSERT INTO platform_fee_received_subscribers(collection_id,subscriber_id) VALUES ?',
        [pending.slice(offset,offset+500).map(row=>[id,row.subscriber_id])]);
    }
    const [[collection]]=await conn.execute(`SELECT pfc.*,${dueFields},cu.full_name confirmed_by_name
      FROM platform_fee_collections pfc LEFT JOIN users cu ON cu.id=pfc.confirmed_by WHERE pfc.id=?`,[id]);
    return {collection};
  });
}
async function dashboardBase(month,year){
  const [totals,billing,recent]=await Promise.all([
    queryOne(`SELECT (SELECT COUNT(*) FROM users WHERE role='owner' AND is_active=1) total_owners,(SELECT COUNT(*) FROM generators WHERE is_active=1) total_generators,(SELECT COUNT(*) FROM subscriber_profiles WHERE account_status='active') total_subscribers,(SELECT COUNT(*) FROM users WHERE role='collector' AND is_active=1) total_collectors,(SELECT COUNT(*) FROM subscriptions WHERE is_active=1) active_subscriptions`),
    queryOne(`SELECT COUNT(*) total_bills,SUM(status='paid') paid_bills,SUM(status IN ('unpaid','partially_paid')) open_bills,COALESCE(SUM(CASE WHEN combined_parent_bill_id IS NULL THEN total_ttc_lbp ELSE 0 END),0) total_billed_lbp,COALESCE((SELECT SUM(p.amount_lbp) FROM payments p WHERE p.status='completed' AND MONTH(p.paid_at)=? AND YEAR(p.paid_at)=?),0) total_collected_lbp,COALESCE(SUM(CASE WHEN status IN ('unpaid','partially_paid') THEN remaining_balance_lbp ELSE 0 END),0) outstanding_lbp FROM bills WHERE month=? AND year=?`,[month,year,month,year]),
    query(`SELECT b.id,b.invoice_number,b.month,b.year,b.status,b.amount_due_lbp AS amount,0 AS platform_fee,b.remaining_balance_lbp,sp.full_name subscriber_name,g.name generator_name FROM bills b JOIN subscriptions s ON s.id=b.subscription_id JOIN subscriber_profiles sp ON sp.id=s.subscriber_id JOIN plans p ON p.id=s.plan_id JOIN generators g ON g.id=p.generator_id ORDER BY b.generated_at DESC LIMIT 10`)
  ]);
  return {totals,billing,recent};
}
async function settings(){return query('SELECT setting_key,setting_value,description,updated_at FROM platform_settings ORDER BY setting_key');}
async function updateSetting(key,value){await query('INSERT INTO platform_settings(setting_key,setting_value) VALUES (?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)',[key,String(value)]);return queryOne('SELECT * FROM platform_settings WHERE setting_key=?',[key]);}
async function reportSummary(month,year){
  const [platform,billing,paymentMethods,collections,platformFees]=await Promise.all([
    queryOne(`SELECT (SELECT COUNT(*) FROM users WHERE is_active=1) active_users,
      (SELECT COUNT(*) FROM users WHERE role='owner' AND is_active=1) active_owners,
      (SELECT COUNT(*) FROM generators WHERE is_active=1) active_generators,
      (SELECT COUNT(*) FROM subscriptions WHERE is_active=1) active_subscriptions,
      (SELECT COUNT(*) FROM users WHERE role='collector' AND is_active=1) active_collectors`),
    queryOne(`SELECT COUNT(*) bills_generated,COALESCE(SUM(CASE WHEN combined_parent_bill_id IS NULL THEN kwh_used ELSE 0 END),0) consumption_kwh,
      SUM(status='paid') paid_bills,SUM(status='unpaid') unpaid_bills,SUM(status='partially_paid') partially_paid_bills,
      SUM(status='waived') waived_bills,SUM(status='carried_forward') carried_forward_bills,
      SUM(status IN ('unpaid','partially_paid')) open_bills,SUM(is_fixed_amount=1) fixed_bills,SUM(is_fixed_amount=0) metered_bills,
      (SELECT COUNT(*) FROM meter_readings WHERE MONTH(reading_date)=? AND YEAR(reading_date)=?) meter_readings
      FROM bills WHERE month=? AND year=?`,[month,year,month,year]),
    query(`SELECT payment_method,COUNT(*) payments_count
      FROM payments WHERE status='completed' AND MONTH(paid_at)=? AND YEAR(paid_at)=?
      GROUP BY payment_method ORDER BY payments_count DESC,payment_method`,[month,year]),
    query(`SELECT pfc.owner_id,COALESCE(go.business_name,u.full_name) owner_name,
      pfc.subscriber_count,pfc.fee_per_subscriber_usd,pfc.expected_amount_usd,pfc.status,pfc.received_amount_usd,${dueFields}
      FROM platform_fee_collections pfc JOIN generator_owners go ON go.id=pfc.owner_id JOIN users u ON u.id=go.user_id
      WHERE pfc.month=? AND pfc.year=? ORDER BY owner_name,pfc.owner_id`,[month,year]),
    queryOne(`SELECT COUNT(*) owners_billed,COALESCE(SUM(expected_amount_usd),0) expected_usd,
      COALESCE(SUM(received_amount_usd),0) received_usd,
      COALESCE(SUM(expected_amount_usd-received_amount_usd),0) pending_usd
      FROM platform_fee_collections WHERE month=? AND year=?`,[month,year])
  ]);
  return {period:{month,year},platform,billing,payment_methods:paymentMethods,platform_fee_collections:collections,platform_fees:platformFees};
}
module.exports={getSettingValue,syncPlatformFeeCollections,platformFeeSnapshot,confirmPlatformFee,dashboardBase,settings,updateSetting,reportSummary};
