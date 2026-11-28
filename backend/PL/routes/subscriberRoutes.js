'use strict';
const express=require('express');
const {body,param}=require('express-validator');
const c=require('../controllers/subscriberController');
const h=require('../../utils/asyncHandler');
const {authenticate,requireSubscriber}=require('../../middleware/auth');
const {validate}=require('../../middleware/validate');

const r=express.Router();
r.use(authenticate,requireSubscriber);
const id=(name='id')=>param(name).isInt({min:1});
r.get('/registration-destinations',h(c.destinations));
r.post('/registration-application',[
  body('generator_id').isInt({min:1,max:2147483647}),
  body('plan_id').isInt({min:1,max:2147483647}).withMessage('Choose a subscription plan'),
  body('location_address').trim().isLength({min:2,max:400}),
],validate,h(c.apply));
r.get('/dashboard',h(c.dashboard));
r.get('/subscription',h(c.subscription));
r.get('/consumption',h(c.consumption));
r.get('/bills',h(c.bills));
r.get('/bills/:id',[id()],validate,h(c.bill));
r.get('/payments',h(c.payments));
r.get('/outages',h(c.outages));
r.post('/bills/:id/stripe-checkout',[id()],validate,h(c.startStripeCheckout));
r.post('/stripe-checkouts/confirm',[body('session_id').isString().matches(/^cs_test_[A-Za-z0-9]{1,247}$/)],validate,h(c.confirmStripeCheckout));
module.exports=r;
