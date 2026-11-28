'use strict';
const sharp=require('sharp');
const {startWorker,withTimeout}=require('../../DAL/providers/localOcr');
const {roundMechanicalReading}=require('../domain/ocrRules');
const AppError=require('../../utils/AppError');

const MIN_CONFIDENCE=.6;
const COUNTER_FORMAT=/^\d{5}(?:[.,]?\d)?$/;

function getReadUrl(){
  const url=new URL(process.env.AZURE_OCR_ENDPOINT);
  if(url.protocol!=='https:'||url.username||url.password||!process.env.AZURE_OCR_KEY)throw new Error('Invalid Azure OCR configuration');
  return new URL('/computervision/imageanalysis:analyze?api-version=2024-02-01&features=read',url);
}

async function readImage(readUrl,image,signal){
  const response=await fetch(readUrl,{
    method:'POST',redirect:'error',signal,body:image,
    headers:{'Content-Type':'application/octet-stream','Ocp-Apim-Subscription-Key':process.env.AZURE_OCR_KEY},
  });
  if(!response.ok)throw new Error('Azure OCR request failed');
  const data=await response.json();
  return (data.readResult?.blocks||[]).flatMap(block=>block.lines).map(line=>({
    text:line.text.trim(),
    box:boundingBox(line.boundingPolygon),
    words:line.words.map(word=>({...word,box:boundingBox(word.boundingPolygon)})),
  }));
}

function boundingBox(points){
  const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
  return {left:Math.min(...xs),right:Math.max(...xs),top:Math.min(...ys),bottom:Math.max(...ys)};
}

function centerY(box){return (box.top+box.bottom)/2;}
function height(box){return box.bottom-box.top;}
function compact(line){return line.text.replace(/\s/g,'');}

function findCounters(lines){
  const units=lines.filter(line=>/^kWh\b/i.test(line.text)&&!/^kWh\s+meter/i.test(line.text));
  return lines.filter(line=>COUNTER_FORMAT.test(compact(line))).flatMap(line=>{
    const {left,right,top,bottom}=line.box;
    const h=height(line.box);
    if(h<8||right-left<2*h)return [];
    const unit=units.filter(u=>u.box.left>=right-h*.25&&u.box.left<right+2.5*h&&Math.abs(centerY(u.box)-centerY(line.box))<h*.7)
      .sort((a,b)=>a.box.left-b.box.left)[0];
    return unit?[{line,left:left-Math.round(h*.12),right:unit.box.left,top:top-Math.round(h*.12),bottom,h}]:[];
  });
}

function findSerials(lines,width){
  return lines.flatMap(line=>{
    const match=line.text.match(/^NO\s*[.:#-]?\s*((?:\d\s*){6,20})$/i);
    if(match&&line.box.right<width-2)return [{number:match[1].replace(/\s/g,''),box:line.box}];
    if(!/^NO\s*[.:#-]?$/i.test(line.text))return [];
    const serial=lines.filter(candidate=>/^\d{6,20}$/.test(compact(candidate))&&candidate.box.left>=line.box.right
      &&candidate.box.left-line.box.right<height(line.box)*6&&candidate.box.right<width-2
      &&Math.abs(centerY(candidate.box)-centerY(line.box))<=height(line.box)*1.25)
      .sort((a,b)=>a.box.left-b.box.left)[0];
    return serial?[{number:compact(serial),box:serial.box}]:[];
  });
}

function pairSerials(counters,serials){
  const pairs=new Map(counters.map(counter=>[counter,[]]));
  for(const serial of serials){
    const matches=counters.filter(counter=>serial.box.left<counter.right&&serial.box.right>counter.left
      &&serial.box.top>=counter.bottom-counter.h*.25&&serial.box.top<counter.bottom+counter.h*5)
      .map(counter=>({counter,distance:serial.box.top-counter.bottom})).sort((a,b)=>a.distance-b.distance);
    if(matches.length===1||(matches.length>1&&matches[1].distance-matches[0].distance>matches[0].counter.h))pairs.get(matches[0].counter).push(serial.number);
  }
  return pairs;
}

function rect(box,width,height){
  const left=Math.max(0,box.left),top=Math.max(0,box.top);
  return {left,top,width:Math.min(width,box.right)-left,height:Math.min(height,box.bottom)-top};
}

function isRed(r,g,b){return r>55&&r>1.3*g&&r>1.3*b&&r-g>25;}

async function locateRed(image,counter,size){
  const crop=rect(counter,size.width,size.height);
  const rgb=await sharp(image).extract(crop).removeAlpha().raw().toBuffer();
  let first=crop.width,last=0,count=0;
  for(let y=0;y<crop.height;y++){
    for(let x=Math.floor(crop.width*.55);x<crop.width;x++){
      const offset=(y*crop.width+x)*3;
      if(!isRed(rgb[offset],rgb[offset+1],rgb[offset+2]))continue;
      first=Math.min(first,x);
      last=Math.max(last,x);
      count++;
    }
  }
  const wheelWidth=last-first+1;
  if(count<crop.width*crop.height*.02||wheelWidth<counter.h*.25||wheelWidth>counter.h*1.6)return null;
  return {left:crop.left+first,right:crop.left+last+1,width:wheelWidth};
}

async function focusImage(image,crop,scale,border,channel){
  let focus=sharp(image).extract(crop);
  if(channel!==undefined)focus=focus.extractChannel(channel).normalise().negate({alpha:false});
  // Encode before adding a border so Sharp resizes the crop instead of the padded image.
  const enlarged=await focus.resize({width:crop.width*scale}).png().toBuffer();
  return sharp(enlarged).extend({top:border,bottom:border,left:border,right:border,background:'#fff'}).png().toBuffer();
}

function focusedDigits(lines,pattern){
  const candidates=lines.filter(line=>pattern.test(compact(line))&&line.words.length
    &&line.words.every(word=>word.confidence>=MIN_CONFIDENCE));
  if(candidates.length!==1)return null;
  return {value:compact(candidates[0]),confidence:Math.min(...candidates[0].words.map(word=>word.confidence))};
}

function insetCrop(crop,{top=0,bottom=0,left=0,right=0}){
  return {
    left:crop.left+Math.round(crop.width*left),top:crop.top+Math.round(crop.height*top),
    width:Math.round(crop.width*(1-left-right)),height:Math.round(crop.height*(1-top-bottom)),
  };
}

async function readBlack(image,crop,words,read){
  const original=words.map(word=>word.text).join('');
  const confidence=Math.min(...words.map(word=>word.confidence));
  if(/^\d{5}$/.test(original)&&confidence>=MIN_CONFIDENCE)return {value:original,confidence};
  const full=focusedDigits(await read(await focusImage(image,crop,3,42,1)),/^\d{5}$/);
  if(full)return full;
  // A narrow leading wheel may disappear during the close-up. Reuse the original
  // suggestion only when the other four digits independently agree.
  if(!/^\d{5}$/.test(original)||words[0].text.length!==1||confidence<.25
    ||!words.slice(1).every(word=>word.confidence>=MIN_CONFIDENCE))return null;
  const middle=insetCrop(crop,{top:.12,bottom:.17});
  const suffix=focusedDigits(await read(await focusImage(image,middle,4,60,1)),/^\d{4}$/);
  return suffix?.value===original.slice(1)?{value:original,confidence}:null;
}

async function readRed(image,crop,read){
  const full=focusedDigits(await read(await focusImage(image,crop,5,65,1)),/^\d$/);
  if(full)return full;
  // Azure's text detector can skip an isolated digit on a rotating wheel.
  // Check two tightly cropped views using the bundled single-character model.
  const starting=startWorker();
  let worker;
  try{
    worker=await withTimeout(starting,3500);
    await withTimeout(worker.setParameters({tessedit_pageseg_mode:'10',tessedit_char_whitelist:'0123456789'}),1000);
    const results=[];
    for(const top of [.27,.29]){
      const digit=await focusImage(image,insetCrop(crop,{top,left:.07,right:.08}),4,25,1);
      const result=await withTimeout(worker.recognize(digit),2000);
      results.push({value:result.data.text.trim(),confidence:result.data.confidence/100});
    }
    const [a,b]=results;
    return /^\d$/.test(a.value)&&a.value===b.value&&Math.min(a.confidence,b.confidence)>=.25
      ? {value:a.value,confidence:Math.min(a.confidence,b.confidence)}:null;
  }catch(_){
    return null;
  }finally{
    if(worker)await worker.terminate();
    else starting.then(late=>late.terminate()).catch(()=>{});
  }
}

async function readCounter(image,counter,size,read){
  const red=await locateRed(image,counter,size);
  const digits=compact(counter.line);
  const words=counter.line.words;
  const overall=Math.min(...words.map(word=>word.confidence));
  const explicit=digits.match(/^(\d{5})[.,](\d)$/);
  if(explicit&&overall>=MIN_CONFIDENCE)return {value:roundMechanicalReading(explicit[1],explicit[2]),confidence:overall};
  if(!red)return null;
  const redBoundary=red.left+red.width*.45;
  if(digits.length===6&&overall>=MIN_CONFIDENCE&&words.at(-1).box.right>=redBoundary){
    return {value:roundMechanicalReading(digits.slice(0,-1),digits.at(-1)),confidence:overall};
  }
  const black=words.filter(word=>word.box.right<redBoundary);
  const blackCrop=rect({...counter,right:red.left+Math.round(red.width*.06)},size.width,size.height);
  const redCrop=rect({...counter,left:red.left-Math.round(red.width*.08),right:red.right+Math.round(red.width*.09)},size.width,size.height);
  const knownRed=words.at(-1);
  const [prefix,tenth]=await Promise.all([
    readBlack(image,blackCrop,black,read),
    knownRed.box.left>=red.left&&/^\d$/.test(knownRed.text)&&knownRed.confidence>=MIN_CONFIDENCE
      ? {value:knownRed.text,confidence:knownRed.confidence}
      : readRed(image,redCrop,read),
  ]);
  return prefix&&tenth?{value:roundMechanicalReading(prefix.value,tenth.value),confidence:Math.min(prefix.confidence,tenth.confidence)}:null;
}

async function recognizeMeter(imagePath){
  let image,size;
  try{
    ({data:image,info:size}=await sharp(imagePath,{limitInputPixels:24_000_000}).rotate()
      .resize({width:1800,height:1800,fit:'inside',withoutEnlargement:true}).toColourspace('srgb').jpeg({quality:95}).toBuffer({resolveWithObject:true}));
  }catch(_){
    throw new AppError('The uploaded file is not a readable JPG, PNG or WEBP image',422,'INVALID_IMAGE');
  }
  try{
    const url=getReadUrl();
    const signal=AbortSignal.timeout(25_000);
    const read=buffer=>readImage(url,buffer,signal);
    const lines=await read(image);
    const counters=findCounters(lines);
    const serials=findSerials(lines,size.width);
    const rawText=lines.map(line=>line.text).join('\n');
    if(counters.length>4)return {rawText,candidates:[],ambiguous:true};
    if(!counters.length){
      const numbers=[...new Set(serials.map(serial=>serial.number))];
      const candidates=numbers.length===1?[{meterNumber:numbers[0],readingValue:null,confidence:null}]:[];
      return {rawText,candidates,ambiguous:numbers.length>1};
    }
    const pairs=pairSerials(counters,serials);
    const candidates=await Promise.all(counters.filter(counter=>pairs.get(counter).length===1).map(async counter=>{
      const result=await readCounter(image,counter,size,read);
      return {meterNumber:pairs.get(counter)[0],readingValue:result?.value??null,confidence:result?result.confidence*100:null};
    }));
    return {rawText,candidates,ambiguous:counters.length>1};
  }catch(_){
    throw new AppError('Azure OCR could not read the photo. Try a close-up or enter the reading manually.',503,'OCR_UNAVAILABLE');
  }
}

module.exports={recognizeMeter};
