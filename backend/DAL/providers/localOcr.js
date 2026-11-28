'use strict';
const path=require('node:path');
const os=require('node:os');
const {createWorker}=require('tesseract.js');
const english=require('@tesseract.js-data/eng');

function startWorker(){
  return createWorker('eng',1,{
    langPath:english.langPath,gzip:english.gzip,errorHandler:()=>{},
    cachePath:path.join(os.tmpdir(),'powershare-tessdata'),
  });
}

function withTimeout(promise,ms){
  let timer;
  const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('OCR timeout')),ms);});
  return Promise.race([promise,timeout]).finally(()=>clearTimeout(timer));
}

module.exports={startWorker,withTimeout};
