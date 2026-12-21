// Only generated Compose projects and synthetic data. Never restore over a running stack.
import { execFileSync } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";

const source = "cs-drill-" + randomUUID().slice(0, 8);
const target = source + "-restore";
const env = {
  ...process.env, POSTGRES_PORT:"0", S3_PORT:"0", API_PORT:"0",
  ADMIN_EMAIL:"admin@example.test", ADMIN_PASSWORD:randomUUID(),
  MINIO_ROOT_USER:"local-drill", MINIO_ROOT_PASSWORD:randomUUID(),
  PILOT_MODE:"test", PAUSE_ORDERS:"0", TEST_PAYMENT_SECRET:randomUUID(),
  MAX_UPLOAD_BYTES:"33554432", SESSION_TTL:"1h", LINK_TTL:"10m", ORPHAN_TTL:"1h",
};
let project = source;
function docker(args, input) {
  return execFileSync("docker", args, {env,input,timeout:240000,maxBuffer:64<<20,stdio:["pipe","pipe","inherit"]});
}
function compose(...args) {
  return docker(["compose","-f","docker-compose.yml","-p",project,"--profile","app",...args]);
}
function postgres(...args) {
  return compose("exec","-T","postgres",...args).toString().trim();
}
function volumes(action, input) {
  const read = action === "save";
  assert.equal(project,read ? source : target);
  const mount = "type=volume,source="+project+"_s3-data,target=/data"+(read?",readonly":"");
  return docker(["run","--rm","-i","--network","none","--mount",mount,
    "--entrypoint","tar","postgres:17-alpine","-C","/data",read?"-cf":"-xf","-",...(read?["."]:[])],input);
}
let base;
function start() {
  compose("up","--build","-d","--wait","--wait-timeout","90","api");
  base="http://"+compose("port","api","8080").toString().trim()+"/api/v1";
}
async function api(path,token,body) {
  const binary=Buffer.isBuffer(body);
  const res=await fetch(base+path,{
    method:body===undefined?"GET":"POST",
    headers:{"Idempotency-Key":randomUUID(),...(token?{Authorization:"Bearer "+token}:{}),
      "Content-Type":binary?"application/octet-stream":"application/json"},
    body:binary?body:JSON.stringify(body),signal:AbortSignal.timeout(30000),
  });
  if(!res.ok)throw Error(path+" returned "+res.status);
  return res.json();
}
const hash = data=>createHash("sha256").update(data).digest("hex");
const file=Buffer.from(`solid fixture
facet normal 0 0 1
outer loop
vertex 0 0 0
vertex 45 0 0
vertex 0 45 10
endloop
endfacet
endsolid fixture`);

async function order() {
  const {token:g}=await api("/guest/sessions",null,{});
  const {token:a}=await api("/operator/sessions",null,{email:env.ADMIN_EMAIL,password:env.ADMIN_PASSWORD});
  const admin=(path,body)=>api("/operator/"+path,a,body);
  const printer=await admin("printers",{name:"Test",x:100,y:100,z:100,nozzle:0.4});
  await admin("profiles",{printerId:printer.id,name:"test",material:"PLA",nozzle:0.4});
  const spool=await admin("spools",{material:"PLA",color:"black",milligrams:1000000});
  const tariff=await admin("tariffs",{currency:"RUB",pricePerKilogram:100000,machineHourlyRate:10000,
    laborHourlyRate:12000,packaging:500,minimumPartyPrice:1000,fixedPaymentFee:0,
    defectBasisPoints:100,marginBasisPoints:1000,paymentBasisPoints:0,taxBasisPoints:0});
  let model=await api("/models",g,file);
  for(let i=0;i<30 && ["uploaded","processing"].includes(model.state);i++){
    await wait(1000);
    model=await api("/models/"+model.id,g);
  }
  assert.equal(model.state,"awaiting_confirmation");
  assert.equal(model.geometry.views.length,3);
  const partId=model.geometry.parts[0].partId;
  await api("/model-versions/"+model.versionId+"/confirm",g,{});
  const quote=await api("/quotes",g,{modelVersionId:model.versionId,email:"test@example.test",
    parts:[{partId,quantity:6,spoolId:spool.id}]});
  const offer=await admin("quotes/"+quote.id+"/review",{tariffProfileId:tariff.id,total:quote.total,
    expiresAt:new Date(Date.now()+3600000),reason:"Test"});
  await api("/quote-versions/"+quote.id+"/accept",g,{});
  const o=await api("/checkout",g,{quoteVersionId:quote.id,confirmedTotal:offer.total,
    recipient:"Test",deliveryAddress:"Test street"});
  await api("/sandbox/payments/"+o.paymentId,g,{});
  const jobs=(await admin("orders/"+o.id)).jobs;
  const mesh=await fetch(base+"/operator/orders/"+o.id+"/model?partId="+partId,{headers:{Authorization:"Bearer "+a}});
  assert.equal(mesh.status,200);
  assert.equal((await mesh.arrayBuffer()).byteLength,134);
  assert.equal(jobs.length,2);
  for(const job of jobs){
    const path="jobs/"+job.id+"/attempts";
    await admin(path,{state:"running",parts:[]});
    await admin(path,{state:"succeeded",parts:[{partId,good:job.parts[0].quantity,defective:0}]});
  }
  await admin("orders/"+o.id+"/quality",{approved:true,reason:"Test",dimensionsOK:true,colorsOK:true,packed:true});
  const shipment=await admin("shipments",{orderId:o.id});
  await admin("shipments/"+shipment.id+"/tracking",{trackingNumber:"DRILL-1",carrier:"local"});
  return {id:o.id,g,a,model};
}

function audit() {
  const sql=`SELECT v.storage_key,v.storage_version,v.sha256,p.id,o.id,s.tracking_number,
    (SELECT count(*) FROM production_jobs j WHERE j.order_id=o.id)
    FROM orders o JOIN payments p ON p.order_id=o.id JOIN quotes q ON q.id=o.quote_id
    JOIN model_versions v ON v.id=q.model_version_id JOIN shipments s ON s.order_id=o.id
    JOIN sandbox_charges c ON c.payment_id=p.id AND c.order_id=o.id AND c.paid AND c.amount=p.amount
    WHERE p.state='succeeded' AND o.state='shipped'`;
  const row=postgres("psql","-U","chronostrata","-Atc",sql);
  const [key,version,digest,,,track,count]=row.split("|");
  assert.equal(digest,hash(file));
  assert.equal(track,"DRILL-1");
  assert.equal(count,"2");
  const bytes=compose("run","--rm","--no-deps","-T","--entrypoint","/bin/sh","s3-init","-ec",
    'mc alias set local http://s3:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null; mc cat --version-id "$1" "local/models/$2"',
    "verify",version,key);
  assert.equal(hash(bytes),digest);
  return row;
}
try {
  console.log("Test projects",source,target);
  compose("up","-d","--wait","postgres","s3");
  compose("run","--rm","--no-deps","s3-init");
  compose("build","api");
  compose("run","--rm","--no-deps","api","/app/migrate");
  start();
  const {id,g,a}=await order();
  const before=audit();
  compose("stop","api","s3");
  const pg=compose("exec","-T","postgres","pg_dump","-U","chronostrata","-Fc","chronostrata");
  const objects=volumes("save");
  compose("stop","postgres");
  const startTime=Date.now();
  project=target;
  env.PAUSE_ORDERS="1";
  compose("up","-d","--wait","postgres");
  compose("create","s3");
  volumes("restore",objects);
  docker(["compose","-f","docker-compose.yml","-p",target,"exec","-T","postgres","pg_restore",
    "-U","chronostrata","--exit-on-error","--single-transaction","-d","chronostrata"],pg);
  compose("up","-d","--wait","s3");
  assert.equal(audit(),before);
  start();
  assert.equal((await api("/orders/"+id,g)).trackingNumber,"DRILL-1");
  assert.equal((await api("/operator/orders/"+id,a)).jobs.length,2);
  console.log("Restore verified in",(Date.now()-startTime)/1000,"seconds. No missing order, payment, jobs, object or shipment.");
} finally {
  for(project of [source,target]) compose("stop");
}
