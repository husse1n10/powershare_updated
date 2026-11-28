'use strict';
const AppError=require('../../utils/AppError');
const PASSWORD_PATTERN=/^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9\s])\S{8,128}$/;
const PHONE_FORMAT_MESSAGE='Enter +961 followed by seven or eight digits.';
const PHONE_PATTERN=/^\+961[0-9]{7,8}$/;

function isValidPhone(value,{required=false}={}){
  if(value==null) return !required;
  if(typeof value!=='string') return false;
  const phone=value.trim();
  return phone===''?!required:PHONE_PATTERN.test(phone);
}

function normalizeUsername(value){return String(value||'').trim();}
function validateUsername(value){
  const username=normalizeUsername(value);
  if(username.length<3)throw new AppError('Username must be at least 3 characters',422,'INVALID_USERNAME');
  if(username.length>80)throw new AppError('Username must be 80 characters or fewer',422,'INVALID_USERNAME');
  if(!/^[A-Za-z0-9_.-]+$/.test(username))throw new AppError('Username may contain letters, numbers, dot, underscore and hyphen only',422,'INVALID_USERNAME');
  return username;
}
function validateRoleCreationContext(role,{ownerId=null}={}){
  if(role==='collector'&&!ownerId)throw new AppError('Owner is required for collector',422,'OWNER_REQUIRED');
  return true;
}
function validatePassword(value){
  if(typeof value!=='string')throw new AppError('Password must be text',422,'INVALID_PASSWORD_FORMAT');
  const password=value;
  if(password.length<8)throw new AppError('Password must be at least 8 characters',422,'WEAK_PASSWORD');
  if(password.length>128)throw new AppError('Password must be 128 characters or fewer',422,'INVALID_PASSWORD_LENGTH');
  if(!PASSWORD_PATTERN.test(password))throw new AppError('Password must include uppercase and lowercase letters, a number and a symbol, without spaces',422,'INVALID_PASSWORD_FORMAT');
  if(Buffer.byteLength(password,'utf8')>72)throw new AppError('Password is too long. Use a shorter password.',422,'INVALID_PASSWORD_LENGTH');
  return password;
}
function validateProfileData(data={}){
  if(data.full_name!==undefined){const name=String(data.full_name||'').trim();if(name.length<2||name.length>150)throw new AppError('Full name must be between 2 and 150 characters',422,'INVALID_FULL_NAME');}
  if(data.email!==undefined&&data.email!==null&&String(data.email).trim()){const email=String(data.email).trim();if(email.length>150||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new AppError('Invalid email address',422,'INVALID_EMAIL');}
  if(!isValidPhone(data.phone))throw new AppError(PHONE_FORMAT_MESSAGE,422,'INVALID_PHONE');
  if(data.preferred_language!==undefined&&!['en','ar'].includes(String(data.preferred_language)))throw new AppError('Preferred language must be en or ar',422,'INVALID_LANGUAGE');
  return true;
}
module.exports={PASSWORD_PATTERN,PHONE_FORMAT_MESSAGE,isValidPhone,normalizeUsername,validateUsername,validateRoleCreationContext,validatePassword,validateProfileData};
