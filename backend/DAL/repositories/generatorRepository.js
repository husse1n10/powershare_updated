'use strict';
const {query,queryOne}=require('../database/connection');
async function listByOwner(ownerId){return query(`SELECT g.*, COUNT(DISTINCT p.id) plan_count, COUNT(DISTINCT s.id) subscriber_count
FROM generators g LEFT JOIN plans p ON p.generator_id=g.id LEFT JOIN subscriptions s ON s.plan_id=p.id AND s.is_active=1
WHERE g.owner_id=? GROUP BY g.id ORDER BY g.created_at DESC`,[ownerId]);}
async function findById(ownerId,id){return queryOne('SELECT * FROM generators WHERE id=? AND owner_id=?',[id,ownerId]);}
async function create(ownerId,d){const r=await query('INSERT INTO generators(owner_id,name,location_name,total_kw,max_amperage,status,is_active) VALUES (?,?,?,?,?,?,?)',[ownerId,d.name,d.location_name,Number(d.total_kw||0),d.max_amperage??null,d.status||'active',d.is_active??1]);return findById(ownerId,r.insertId);}
async function update(ownerId,id,d){const allowed=['name','location_name','total_kw','max_amperage','status','is_active'];const keys=Object.keys(d).filter(k=>allowed.includes(k));if(keys.length)await query(`UPDATE generators SET ${keys.map(k=>`${k}=?`).join(',')} WHERE id=? AND owner_id=?`,[...keys.map(k=>d[k]),id,ownerId]);return findById(ownerId,id);}
async function remove(ownerId,id){return query('UPDATE generators SET is_active=0,status=\'inactive\' WHERE id=? AND owner_id=?',[id,ownerId]);}
async function listAll(){return query(`SELECT g.*,u.full_name owner_name,go.business_name,
COUNT(DISTINCT p.id) plan_count,COUNT(DISTINCT s.id) subscriber_count
FROM generators g JOIN generator_owners go ON go.id=g.owner_id JOIN users u ON u.id=go.user_id
LEFT JOIN plans p ON p.generator_id=g.id LEFT JOIN subscriptions s ON s.plan_id=p.id AND s.is_active=1
GROUP BY g.id ORDER BY g.created_at DESC`);}
async function listMainMeters(ownerId){return query('SELECT * FROM owner_main_meters WHERE owner_id=? ORDER BY created_at DESC',[ownerId]);}
async function findMainMeter(ownerId,id){return id?queryOne('SELECT * FROM owner_main_meters WHERE id=? AND owner_id=?',[id,ownerId]):null;}
async function createMainMeter(ownerId,d){const r=await query('INSERT INTO owner_main_meters(owner_id,meter_number,initial_kwh,notes) VALUES (?,?,?,?)',[ownerId,d.meter_number,Number(d.initial_kwh||0),d.notes||null]);return queryOne('SELECT * FROM owner_main_meters WHERE id=?',[r.insertId]);}
async function updateMainMeter(ownerId,id,d){await query('UPDATE owner_main_meters SET meter_number=?,initial_kwh=?,is_active=?,notes=? WHERE id=? AND owner_id=?',[d.meter_number,Number(d.initial_kwh||0),d.is_active??1,d.notes||null,id,ownerId]);return queryOne('SELECT * FROM owner_main_meters WHERE id=? AND owner_id=?',[id,ownerId]);}
async function removeMainMeter(ownerId,id){return query('UPDATE owner_main_meters SET is_active=0 WHERE id=? AND owner_id=?',[id,ownerId]);}
async function listPlans(ownerId){return query(`SELECT p.*,g.name generator_name FROM plans p JOIN generators g ON g.id=p.generator_id WHERE g.owner_id=? ORDER BY g.name,p.ampere`,[ownerId]);}
async function findPlan(ownerId,id){return queryOne('SELECT p.*,g.owner_id,g.name generator_name FROM plans p JOIN generators g ON g.id=p.generator_id WHERE p.id=? AND g.owner_id=?',[id,ownerId]);}
async function createPlan(ownerId,d){
  const r=await query(`INSERT INTO plans(generator_id,name,ampere,monthly_cost_lbp,maintenance_lbp,is_active)
    SELECT id,?,?,?,?,1 FROM generators WHERE id=? AND owner_id=? AND is_active=1 AND status='active'`,
  [d.name,Number(d.ampere),Number(d.monthly_cost_lbp||0),Number(d.maintenance_lbp||0),d.generator_id,ownerId]);
  return r.affectedRows?findPlan(ownerId,r.insertId):null;
}
async function updatePlan(ownerId,id,d){const p=await findPlan(ownerId,id);if(!p)return null;await query('UPDATE plans SET name=?,ampere=?,monthly_cost_lbp=?,maintenance_lbp=?,is_active=? WHERE id=?',[d.name??p.name,d.ampere??p.ampere,d.monthly_cost_lbp??p.monthly_cost_lbp,d.maintenance_lbp??p.maintenance_lbp,d.is_active??p.is_active,id]);return findPlan(ownerId,id);}
async function removePlan(ownerId,id){const p=await findPlan(ownerId,id);if(!p)return null;await query('UPDATE plans SET is_active=0 WHERE id=?',[id]);return true;}
async function listPricing(ownerId,month,year){const params=[ownerId];let where='WHERE pmp.owner_id=?';if(month){where+=' AND pmp.month=?';params.push(month);}if(year){where+=' AND pmp.year=?';params.push(year);}return query(`SELECT pmp.*,p.name plan_name,p.ampere,g.name generator_name FROM plan_monthly_pricing pmp JOIN plans p ON p.id=pmp.plan_id JOIN generators g ON g.id=p.generator_id ${where} ORDER BY pmp.year DESC,pmp.month DESC,g.name,p.ampere`,params);}
async function upsertPricing(ownerId,d){const p=await findPlan(ownerId,d.plan_id);if(!p)return null;await query(`INSERT INTO plan_monthly_pricing(owner_id,plan_id,month,year,threshold_kwh,base_cost_below_lbp,base_cost_above_lbp,maintenance_lbp,usd_lbp_rate)
VALUES (?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE threshold_kwh=VALUES(threshold_kwh),base_cost_below_lbp=VALUES(base_cost_below_lbp),base_cost_above_lbp=VALUES(base_cost_above_lbp),maintenance_lbp=VALUES(maintenance_lbp),usd_lbp_rate=VALUES(usd_lbp_rate)`,[ownerId,d.plan_id,d.month,d.year,d.threshold_kwh,d.base_cost_below_lbp,d.base_cost_above_lbp,d.maintenance_lbp,d.usd_lbp_rate]);return queryOne('SELECT * FROM plan_monthly_pricing WHERE plan_id=? AND month=? AND year=?',[d.plan_id,d.month,d.year]);}
async function deletePricing(ownerId,planId,month,year){return query('DELETE FROM plan_monthly_pricing WHERE owner_id=? AND plan_id=? AND month=? AND year=?',[ownerId,planId,month,year]);}
// Latest monthly price at or before the period: prices carry forward until the owner changes them.
async function getEffectivePricing(ownerId,planId,month,year){return queryOne('SELECT * FROM plan_monthly_pricing WHERE owner_id=? AND plan_id=? AND (year<? OR (year=? AND month<=?)) ORDER BY year DESC,month DESC LIMIT 1',[ownerId,planId,year,year,month]);}
async function getPricing(ownerId,planId,month,year){return queryOne('SELECT * FROM plan_monthly_pricing WHERE owner_id=? AND plan_id=? AND month=? AND year=?',[ownerId,planId,month,year]);}
async function getOwnerSettings(ownerId){return queryOne(`SELECT go.*,u.full_name,u.phone,u.email,u.username FROM generator_owners go JOIN users u ON u.id=go.user_id WHERE go.id=?`,[ownerId]);}
async function updateOwnerSettings(ownerId,d){const allowed=['business_name','company_name','company_address','company_street','company_city','capital_lbp','fiscal_number','registry_number','phone2','vat_rate','vat_enabled','usd_lbp_rate','invoice_prefix','invoice_title','invoice_recipient_prefix','invoice_item_label','invoice_old_label','invoice_new_label','invoice_usage_label','invoice_price_label','invoice_total_label','invoice_issue_date_label','invoice_period_label','invoice_area_label','invoice_address_label','invoice_phone_label','invoice_meter_label','notes'];const keys=Object.keys(d).filter(k=>allowed.includes(k));if(keys.length)await query(`UPDATE generator_owners SET ${keys.map(k=>`${k}=?`).join(',')} WHERE id=?`,[...keys.map(k=>d[k]),ownerId]);return getOwnerSettings(ownerId);}
module.exports={getEffectivePricing,listByOwner,findById,create,update,remove,listAll,listMainMeters,findMainMeter,createMainMeter,updateMainMeter,removeMainMeter,listPlans,findPlan,createPlan,updatePlan,removePlan,listPricing,upsertPricing,deletePricing,getPricing,getOwnerSettings,updateOwnerSettings};
