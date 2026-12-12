const assert = require('node:assert/strict');
const readline = require('node:readline');

const service = process.argv[2];
assert.ok(['api','web'].includes(service));
const log = readline.createInterface({input:process.stdin,crlfDelay:Infinity});
const statusCounts = {};
let lines=0;
let retained=0;

function emit(entry) {
  process.stdout.write(JSON.stringify(entry)+'\n');
  retained++;
}

log.on('line',(line)=>{
  lines++;
  const timestamped=line.match(/^([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z)\s+(.*)$/);
  if (!timestamped) return;
  const [,timestamp,text]=timestamped;
  if (service==='api') {
    let message;
    try { message=JSON.parse(text); }
    catch { return; }
    if (message.event!=='http_span' || !Number.isInteger(message.status)) return;
    const rawRoute=typeof message.route==='string'?message.route.split(/[?#]/,1)[0]:'';
    const route=/^\/[a-zA-Z0-9/:._-]{0,200}$/.test(rawRoute)?rawRoute:'[route withheld]';
    const method=/^(?:GET|HEAD|POST|PATCH|PUT|DELETE|OPTIONS)$/.test(message.method)?message.method:null;
    const traceId=/^[a-f0-9]{32}$/.test(message.traceId)?message.traceId:null;
    const durationMs=Number.isFinite(message.durationMs)?message.durationMs:null;
    statusCounts[message.status]=(statusCounts[message.status]??0)+1;
    emit({timestamp,route,method,status:message.status,durationMs,traceId});
    return;
  }
  const known=[/Listing unavailable/i,/Could not load professional profile/i,/Rate limit exceeded/i,/Minified React error #\d+/i]
    .map((pattern)=>text.match(pattern)?.[0]).find(Boolean);
  if (known || /(?:\bError\b|\bTimeout\b|\bdigest\b|\bException\b)/i.test(text)) {
    const digest=text.match(/digest:\s*['"]?(\d{1,20})\b/i)?.[1];
    emit({timestamp,event:known??'Web runtime error line',...(digest&&{digest})});
  }
});

log.on('close',()=>emit({service,scannedLines:lines,retainedLines:retained,...(service==='api'&&{statusCounts})}));
