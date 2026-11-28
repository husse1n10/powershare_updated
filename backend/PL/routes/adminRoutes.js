'use strict';
const express=require('express');
const {body,param,query}=require('express-validator');
const c=require('../controllers/adminController');
const h=require('../../utils/asyncHandler');
const {authenticate,requireAdmin}=require('../../middleware/auth');
const {validate,phoneField}=require('../../middleware/validate');

const {PASSWORD_PATTERN}=require('../../BLL/domain/accountRules');
const r=express.Router();
r.use(authenticate,requireAdmin);
const id=(name='id')=>param(name).isInt({min:1});
const period=[query('month').optional().isInt({min:1,max:12}),query('year').optional().isInt({min:2020,max:2200})];

r.get('/dashboard',period,validate,h(c.dashboard));
r.get('/platform-fees',period,validate,h(c.platformFees));
r.get('/users',[
  query('role').optional().isIn(['admin','owner','collector','subscriber']),
  query('search').optional().trim().isLength({max:150}),
],validate,h(c.listUsers));
r.post('/users',[
  body('full_name').trim().isLength({min:2,max:150}),
  body('username').isString().bail().trim().isLength({min:3,max:80}).matches(/^[A-Za-z0-9_.-]+$/),
  body('password').isString().bail().isLength({min:8,max:128}).matches(PASSWORD_PATTERN),
  body('role').isIn(['admin','owner']),
  body('email').optional({checkFalsy:true}).isEmail().isLength({max:150}),
  phoneField(),
  body('business_name').optional({checkFalsy:true}).trim().isLength({max:200}),
],validate,h(c.createUser));
r.put('/users/:id',[id(),
  body('full_name').optional().trim().isLength({min:2,max:150}),
  body('username').optional().isString().bail().trim().isLength({min:3,max:80}).matches(/^[A-Za-z0-9_.-]+$/),
  body('password').optional({checkFalsy:true}).isString().bail().isLength({min:8,max:128}).matches(PASSWORD_PATTERN),
  body('email').optional({checkFalsy:true}).isEmail().isLength({max:150}),
  phoneField(),
  body('business_name').optional({checkFalsy:true}).trim().isLength({max:200}),
],validate,h(c.updateUser));
r.delete('/users/:id',[id()],validate,h(c.deleteUser));
r.put('/platform-fees/:id/confirm',[
  id(),
  body('received_subscriber_count').isInt({min:0,max:2147483647}).toInt(),
  body('pending_subscriber_count').isInt({min:1,max:2147483647}).toInt(),
  body('pending_amount_usd').isString().bail().matches(/^\d{1,8}(?:\.\d{1,4})?$/),
  body('notes').optional().trim().isLength({max:500}),
],validate,h(c.confirmPlatformFee));
r.get('/generators',h(c.generators));
r.get('/settings',h(c.settings));
r.put('/settings/:key',[
  param('key').trim().matches(/^[a-z0-9_]{2,100}$/),
  body('value').exists().custom(v=>String(v).length<=500),
],validate,h(c.updateSetting));
r.get('/reports/summary',[query('month').optional().isInt({min:1,max:12}),query('year').optional().isInt({min:2020,max:2200})],validate,h(c.report));
r.get('/audit-logs',[
  query('limit').optional().isInt({min:1,max:1000}),
  query('search').optional().isString().bail().trim().isLength({max:150}),
],validate,h(c.audit));
module.exports=r;
