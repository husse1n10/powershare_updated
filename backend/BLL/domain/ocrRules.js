'use strict';
function normalizeMeterNumber(value){return String(value||'').replace(/[^A-Za-z0-9]/g,'').toUpperCase();}

function roundMechanicalReading(blackDigits,redDigit){
  if(!/^\d{1,10}$/.test(blackDigits)||!/^\d$/.test(redDigit))return null;
  return Number(blackDigits)+(Number(redDigit)>=5?1:0);
}

function parseOcrText(text){
  const raw=String(text||'');
  const meters=new Set(),readings=new Set();
  for(const line of raw.split(/[\r\n]+/)){
    const serial=line.match(/\b(?:METER(?:\s+NO\.?)?|SERIAL|NO\.?|N°)\s*[:#-]?\s*([A-Z0-9-]{4,20})(?![A-Z0-9-])/i);
    if(serial)meters.add(normalizeMeterNumber(serial[1]));
    const reading=line.match(/^\s*(?:KWH|READ(?:ING)?|INDEX)\s*[:#-]?\s*(\d{1,10}(?:[.,]\d{1,2})?)(?:\s*kWh)?\s*$/i);
    if(reading)readings.add(Math.round(Number(reading[1].replace(',','.'))));
  }
  return {
    meterNumber:meters.size===1?[...meters][0]:'',
    readingValue:meters.size<=1&&readings.size===1?[...readings][0]:null,
    rawText:raw,
  };
}
module.exports={normalizeMeterNumber,parseOcrText,roundMechanicalReading};
