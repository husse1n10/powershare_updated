'use strict';
const {query}=require('../database/connection');
async function log(d){try{return await query('INSERT INTO audit_logs(user_id,action,entity_type,entity_id,method,route,ip_address,details_json) VALUES (?,?,?,?,?,?,?,?)',[d.user_id||null,d.action,d.entity_type||null,d.entity_id?String(d.entity_id):null,d.method||null,d.route||null,d.ip_address||null,d.details?JSON.stringify(d.details):null]);}catch(e){console.error('Audit log failed:',e.message);return null;}}
async function list({limit=200,search=''}={}){
  const where=search?`WHERE LOCATE(LOWER(?),LOWER(CONCAT_WS(' ',
    COALESCE(u.full_name,CAST(a.user_id AS CHAR),'System'),u.username,a.action,
    a.entity_type,CONCAT('#',a.entity_id),a.method,a.route,a.ip_address,a.created_at)))>0`:'';
  const params=search?[search,Number(limit)]:[Number(limit)];
  return query(`SELECT a.*,u.full_name,u.role FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id
    ${where} ORDER BY a.created_at DESC,a.id DESC LIMIT ?`,params);
}
module.exports={log,list};
