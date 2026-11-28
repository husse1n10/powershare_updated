'use strict';
const { body, validationResult } = require('express-validator');
const { PHONE_FORMAT_MESSAGE, isValidPhone } = require('../BLL/domain/accountRules');

function phoneField(field = 'phone', { required = false } = {}) {
  const chain = body(field);
  if (!required) chain.optional();
  return chain.custom(value => isValidPhone(value, { required })).withMessage(PHONE_FORMAT_MESSAGE)
    .bail().customSanitizer(value => value?.trim() || null);
}
function validate(req, res, next) {
  const errors = validationResult(req);
  if (errors.isEmpty()) return next();
  const details=errors.array().map(({value,...error})=>error);
  return res.status(422).json({ success: false, error: 'Validation failed', code: 'VALIDATION_ERROR', details });
}
module.exports = { validate, phoneField };
