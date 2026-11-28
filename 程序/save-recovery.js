function stable(value) {
 if(value===null||typeof value!=='object')return value;
 if(Array.isArray(value))return value.map(stable);
 return Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])]));
}
const equal=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));

// 已发请求的回执不明时，先比真实服务端版本和内容，不能把重试等同于再次覆盖。
export function saveRecoveryDecision({attempted,baseRevision},latest,current){
 if(!Number.isInteger(latest?.revision)||!latest?.data)return 'blocked';
 if(equal(latest.data,current))return 'saved';
 if(equal(latest.data,attempted)||latest.revision===baseRevision)return 'safe-retry';
 return 'conflict';
}
