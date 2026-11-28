'use strict';
const service=require('../../BLL/services/subscriberService');
const registration=require('../../BLL/services/registrationService');
const stripe=require('../../BLL/services/stripeCheckoutService');
async function destinations(_req,res){res.json(await registration.listDestinationsWithPlans());}
async function apply(req,res){res.status(201).json(await registration.apply(req.user.id,req.body,req));}
async function dashboard(req,res){res.json(await service.dashboard(req.user.id));}
async function subscription(req,res){res.json(await service.subscription(req.user.id));}
async function consumption(req,res){res.json(await service.consumption(req.user.id));}
async function bills(req,res){res.json(await service.bills(req.user.id));}
async function bill(req,res){res.json(await service.bill(req.user.id,req.params.id));}
async function payments(req,res){res.json(await service.payments(req.user.id));}
async function outages(req,res){res.json(await service.outages(req.user.id));}
async function startStripeCheckout(req,res){res.json(await stripe.start(req.user.id,req.params.id));}
async function confirmStripeCheckout(req,res){res.json(await stripe.confirm(req.user.id,req.body.session_id));}
async function stripeWebhook(req,res){await stripe.handleWebhook(req.body,req.get('stripe-signature'));res.sendStatus(204);}
module.exports={destinations,apply,dashboard,subscription,consumption,bills,bill,payments,outages,startStripeCheckout,confirmStripeCheckout,stripeWebhook};
