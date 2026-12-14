(()=>{
const CFG=window.INACC;
const sb=window.supabase.createClient(CFG.SUPABASE_URL,CFG.SUPABASE_KEY);
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rp=n=>'Rp '+Number(n).toLocaleString('id-ID');
const fmtT=iso=>{const d=new Date(iso);return d.toLocaleDateString('id-ID',{day:'2-digit',month:'short',timeZone:'Asia/Jakarta'})+' '+d.toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Jakarta'})};
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
const nameOf=e=>cap(String(e||'').split(/[.@]/)[0]);

/* ===== Data contoh (nanti diganti master Accurate & daftar SOP dari user) ===== */
const UNITS=[['IP11','Apple','iPhone 11','hp'],['IP13','Apple','iPhone 13','hp'],['IP14','Apple','iPhone 14','hp'],['A54','Samsung','Galaxy A54','hp'],['A78','Oppo','A78','hp'],['LNV3','Lenovo','IdeaPad 3','laptop'],['AVB','ASUS','Vivobook 14','laptop'],['ACA','Acer','Aspire 5','laptop']];
const MERK=['Apple','Samsung','Xiaomi','Poco','Redmi','Oppo','Vivo','Realme','Infinix','Tecno','Itel','Huawei','Honor','Nokia','Sony','Motorola','OnePlus','Google','ZTE','Nubia','Meizu','LG','BlackBerry','Evercoss','Advan','Axioo','Zyrex','Asus','Lenovo','Acer','HP','Dell','MSI','Toshiba','Microsoft','Gigabyte','Canon','Epson','Brother','Fujifilm','Sharp','Panasonic'].sort((a,b)=>a.localeCompare(b)).concat(['Lainnya']);
const U=c=>UNITS.find(u=>u[0]===c)||[];
const codeName=c=>{const u=U(c);return u[0]?(u[1]==='Apple'?u[2]:u[1]+' '+u[2]):''};
const unitName=t=>String(t||'').trim();
const norm=s=>String(s||'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
const kodeUnit=t=>{const n=norm(t);if(!n)return '';const u=UNITS.find(x=>norm(codeName(x[0]))===n||norm(x[2])===n||norm(x[1]+' '+x[2])===n);return u?u[0]:''};
const SUF=['PRO','PLUS','MAX','ULTRA','MINI','LITE','SE','FE','5G','4G','PRIME','NEO','AIR','GT'];
function cocokUnit(nama,tipe){ // tipe diketik admin harus tepat muncul di nama barang (iPhone 14 bukan iPhone 14 Pro / iPhone 13)
  const n=' '+norm(nama)+' ';const cand=[norm(tipe)];const m=norm(effMerk());
  if(m&&cand[0].startsWith(m+' '))cand.push(cand[0].slice(m.length+1));
  for(const t of cand){if(t.length<2)continue;let from=0,i;
    while((i=n.indexOf(' '+t+' ',from))>=0){const next=n.slice(i+t.length+2).trim().split(' ')[0];if(!SUF.includes(next))return true;from=i+1}}
  return false;
}
const TEKNISI=['Andi','Bayu','Citra','Dedi'];
const STATUS=['Belum dikerjakan','Sedang dikerjakan','Pending','Done'];
const KATEGORI=['SERVICE HP','SERVICE LAPTOP','SERVICE CPU','SERVICE PRINTER','OTHER'];
const KATJUAL=['PENJUALAN HP','PENJUALAN LAPTOP','PENJUALAN AKSESORIS'];
const KL=['Charger','Casing','SIM card','Memory card','Tas','Unit saja'];
const KR={
 'LCD':{jasa:'JS LCD INTERFACE',h:250000,part:'LCD',for:'hp'},
 'Baterai':{jasa:'JS BATERAI',h:100000,part:'BAT',for:'hp'},
 'Tombol':{jasa:'JS TOMBOL',h:75000,part:'TBL',for:'hp'},
 'Konektor cas':{jasa:'JS KONEKTOR CAS',h:100000,part:'CON',for:'hp'},
 'Kamera':{jasa:'JS KAMERA',h:150000,part:'CAM',for:'hp'},
 'Flexible normal':{jasa:'JS FLEXIBLE NORMAL',h:100000,part:null,for:'hp',sub:['Charge','On/Off','Volume','Finger','Board']},
 'Flexible Z series':{jasa:'JS FLEXIBLE Z SERIES',h:700000,part:null,for:'hp',z:1},
 'Back glass':{jasa:'JS BACK GLASS',h:150000,part:null,for:'hp'},
 'Keyboard':{jasa:'JS KEYBOARD',h:150000,part:null,for:'laptop'},
 'Fan':{jasa:'JS FAN',h:100000,part:null,for:'laptop'},
 'SSD':{jasa:'JS SSD',h:100000,part:null,for:'laptop'},
 'RAM':{jasa:'JS RAM',h:75000,part:null,for:'laptop'},
 'WiFi card':{jasa:'JS WIFI CARD',h:75000,part:null,for:'laptop'},
 'Touchpad':{jasa:'JS TOUCHPAD',h:125000,part:null,for:'laptop'},
 'Casing':{jasa:'JS CASING',h:120000,part:null,for:'both'},
 'Port':{jasa:'JS PORT',h:100000,part:null,for:'both'},
 'Speaker':{jasa:'JS SPEAKER',h:100000,part:null,for:'both'},
 'Jasa non sparepart':{jasa:'JS NON SPAREPART',h:100000,part:null,for:'both'},
 'Mati total':{jasa:'JASA CEK MATI TOTAL',h:0,part:null,for:'both'},
 'Ganti mesin':{jasa:'JS GANTI MESIN',h:500000,part:null,for:'both'},
 'Software':{jasa:'JS SOFTWARE',h:100000,part:null,for:'both'}
};
const jenisAktif=()=>{const k=S.f.kategori||'';return /HP/.test(k)?'hp':/LAPTOP/.test(k)?'laptop':k?'lain':''};
const jenisOK=kr=>{const k=KR[kr],j=jenisAktif();return !j||k.for==='both'||k.for===j};
const PARTNAME={LCD:'LCD',BAT:'BATERAI',TBL:'FLEXIBLE TOMBOL',CON:'KONEKTOR CAS',CAM:'KAMERA BELAKANG'};
const PARTPRICE={LCD:[1350000,700000],BAT:[450000,250000],TBL:[150000,90000],CON:[200000,120000],CAM:[600000,300000]};
const BRG={};
for(const u of UNITS){
  const c=u[0],n=codeName(c).toUpperCase();
  if(u[3]==='hp'){
    for(const p in PARTNAME) BRG[`SP-${p}-${c}`]={nama:`${PARTNAME[p]} ${n}`,kat:'SPAREPART',unit:c,part:p,h:PARTPRICE[p][u[1]==='Apple'?0:1],stok:5};
    BRG[`LUNA-TG-${c}`]={nama:`TEMPERED GLASS LUNA ${n}`,kat:'AKSESORIS',h:45000,stok:8};
    BRG[`LUNA-CC-${c}`]={nama:`CASE CLEAR LUNA ${n}`,kat:'AKSESORIS',h:55000,stok:c==='A78'?0:6};
  }
}
const AK=(k,nama,h,stok,seri)=>{BRG[k]={nama,kat:'AKSESORIS',h,stok,seri:!!seri}};
AK('LUNA-KBL-LTG','KABEL LIGHTNING LUNA 1M',50000,0);AK('QTM-KBL-LTG','KABEL LIGHTNING QUANTUM 1M',50000,10);
AK('LUNA-KBL-TC','KABEL TYPE-C LUNA 1M',45000,7);AK('QTM-KBL-TC','KABEL TYPE-C QUANTUM 1M',45000,9);
AK('LUNA-CC-UNIV','POUCH LUNA UNIVERSAL',55000,5);
AK('LUNA-MSE-WL','MOUSE WIRELESS LUNA',65000,6);AK('LUNA-BAG-LP','TAS LAPTOP LUNA 14"',85000,4);AK('LUNA-CLN-KIT','CLEANING KIT LUNA',35000,9);
AK('BEN-STK-01','STICKER ANTI GORES LUNA',3000,20);AK('BEN-MP-01','MOUSEPAD LUNA',8000,10);
AK('AKS-TWS-01','EARBUDS TWS LUNA T1',150000,6,1);AK('AKS-PB-10K','POWERBANK LUNA 10000MAH',180000,5,1);
const GD=(k,nama,jenis,h,stok)=>{BRG[k]={nama,kat:'GADGET',jenis,h,stok}};
GD('GDG-IP14-128','IPHONE 14 128GB (NEW)','hp',13500000,3);GD('GDG-A54-128','SAMSUNG GALAXY A54 128GB (NEW)','hp',5200000,4);
GD('GDG-A78-128','OPPO A78 128GB (NEW)','hp',3800000,2);GD('GDG-LNV3-512','LENOVO IDEAPAD 3 512GB (SECOND)','laptop',4800000,2);
const ALT={'LUNA-KBL-LTG':'QTM-KBL-LTG','LUNA-KBL-TC':'QTM-KBL-TC','LUNA-CC-A78':'LUNA-CC-UNIV'};
const bundling=u=>{
  if(!u||u.trim().length<2)return [];
  if(jenisAktif()==='laptop')return ['LUNA-MSE-WL','LUNA-BAG-LP','LUNA-CLN-KIT'];
  const ks=Object.keys(BRG);const tg=ks.find(k=>k.startsWith('LUNA-TG-')&&cocokUnit(BRG[k].nama,u));
  const cc=ks.find(k=>k.startsWith('LUNA-CC-')&&k!=='LUNA-CC-UNIV'&&cocokUnit(BRG[k].nama,u));
  return [...(tg?[tg]:[]),cc||'LUNA-CC-UNIV',effMerk().toLowerCase()==='apple'?'LUNA-KBL-LTG':'LUNA-KBL-TC'];
};
const BATAS_BUNDLING=50000;
/* Benefit MFlash Care: barang murah per kategori service. Harganya mengurangi Jasa QC (total nota tetap). */
const benefitRule=()=>{const k=S.f.kategori||'';return k==='SERVICE HP'?{max:5000,ket:'barang di bawah Rp 5.000'}:k==='SERVICE LAPTOP'?{max:10000,re:/MOUSEPAD/,ket:'mousepad di bawah Rp 10.000'}:null};
const isBenefit=b=>{const r=benefitRule();return !!r&&b.kat==='AKSESORIS'&&b.h<r.max&&(!r.re||r.re.test(b.nama))};
const benefitSum=(extra)=>S.scanned.concat(extra?[extra]:[]).filter(c=>isBenefit(BRG[c])).reduce((a,c)=>a+BRG[c].h,0);
const needImei=b=>b.kat==='GADGET'||!!b.seri;
const imeiOK=(b,v)=>{v=String(v||'').trim();return b.kat==='GADGET'&&b.jenis==='hp'?/^\d{15}$/.test(v):/^[A-Za-z0-9]{6,20}$/.test(v)};

/* ===== State (data dokumen & log dibaca dari server; tidak disimpan di browser) ===== */
let S={user:null,me:null,view:'buat',mode:'ppf',wajibSL:true,f:null,j:null,scanned:[],msg:null,setuju:false,selPP:null,notaPS:null,pps:[],pj:[],queue:[],log:[],busy:false,flash:null,loginMsg:null,loginBusy:false};
function effMerk(){return S.f&&S.f.merk==='Lainnya'?String(S.f.merkLain||'').trim():(S.f?S.f.merk:'')}
function blank(){return {pel:null,nama:'',hp:'',merk:'',merkLain:'',unit:'',kr:'',sub:'',teknisi:'',admin:S.user?nameOf(S.user):'',status:'',kategori:'',pin:'',nopin:false,dp:'',kl:[],ket:''}}
function blankJ(){return {pel:null,nama:'',hp:'',admin:S.user?nameOf(S.user):'',kat:'',ket:'',items:[]}}
S.f=blank();S.j=blankJ();
const role=()=>S.me?S.me.role:'ADMIN';
const cabang=()=>S.me?S.me.cabang:'';
const rerender=()=>S.view==='lanjut'?vLanjut():vBuat();
const paintAny=()=>S.view==='jual'?paintJ():paint();
const ppById=id=>S.pps.find(p=>p.id===id);

/* ===== Server ===== */
async function api(aksi,data,quiet,adm){
  const {data:ss}=await sb.auth.getSession();const tok=ss.session&&ss.session.access_token;
  let r;
  try{r=await fetch(adm?CFG.API.replace('/inacc-api','/inacc-admin'):CFG.API,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+tok,apikey:CFG.SUPABASE_KEY},body:JSON.stringify({aksi,data})})}
  catch(e){if(quiet)return null;throw new Error('Tidak bisa menghubungi server')}
  const j=await r.json().catch(()=>({}));
  if(!r.ok){if(quiet)return null;throw new Error(j.error||('Gagal ('+r.status+')'))}
  return j;
}
const log=(aksi,dok,status)=>{api('catat',{aksi,dokumen:dok,status},true)};
async function loadData(){
  const [d,l,s]=await Promise.all([
    sb.from('inacc_docs').select('*').order('dibuat',{ascending:false}).limit(300),
    sb.from('inacc_log').select('*').order('waktu',{ascending:false}).limit(200),
    sb.from('inacc_settings').select('nilai').eq('kunci','wajib_sl').maybeSingle()]);
  if(d.error)throw new Error(d.error.message);if(l.error)throw new Error(l.error.message);
  const docs=d.data||[];const byId=Object.fromEntries(docs.map(x=>[x.id,x]));
  const kid=id=>docs.find(x=>x.ref_id===id&&x.status!=='ditolak'&&x.status!=='gagal');
  const its=p=>(p.items||[]).map(i=>({code:i.kode,nama:i.nama,h:i.harga,imei:i.imei||''}));
  S.pps=[];S.pj=[];S.queue=[];
  for(const r of docs){
    const p=r.payload||{};const base={id:r.id,no:r.no_accurate||r.id.slice(0,8),by:r.dibuat_oleh,t:fmtT(r.dibuat)};
    if(r.tipe==='PP'||r.tipe==='PS'){
      const k=kid(r.id);const status=k?(k.status==='menunggu'?'menunggu':'faktur'):'open';
      if(r.tipe==='PP')S.pps.push({...base,f:p.form,nama:p.nama,hp:p.hp,unit:p.form&&p.form.unit,kr:p.form&&p.form.kr,status});
      else S.pj.push({...base,nama:p.nama,hp:p.hp,admin:p.admin,kat:p.kategori,ket:p.ket,items:its(p),total:p.total,status});
    }else if(r.status==='menunggu'){
      const par=byId[r.ref_id];
      S.queue.push({...base,type:r.tipe==='FP_JUAL'?'jual':'svc',ppNo:par?par.no_accurate:'',f:p.form,nama:p.nama,kat:p.kategori,items:its(p),total:p.total});
    }
  }
  S.log=(l.data||[]).map(x=>({t:fmtT(x.waktu),by:x.email,aksi:x.aksi,dok:x.dokumen||'-',status:x.status||''}));
  S.wajibSL=!(s.data&&s.data.nilai===false);
}
const flash=(t,bad)=>{S.flash={t,bad:!!bad}};

/* ===== Service: barang & cek SOP ===== */
const jasaName=kr=>{const k=KR[kr];return k.sub&&S.f.sub?`${k.jasa} ${S.f.sub.toUpperCase()}`:k.jasa};
const qcOf=k=>k.h<=0?0:(k.z?Math.round(k.h*3/7):Math.max(10000,Math.round(k.h*0.1)));
function items(kr){
  const k=KR[kr];const out=[];if(!k)return out;
  out.push({nama:jasaName(kr),src:'Kalkulator MFlash · terkunci',h:k.h,auto:1});
  const qc=qcOf(k);const ben=benefitSum();
  if(qc>0)out.push({nama:'JASA QC MFLASH CARE',src:(k.z?'Otomatis 30% (Z series)':'Otomatis 10% jasa')+(ben?` − benefit ${rp(ben)}`:''),h:Math.max(0,qc-ben),auto:1});
  for(const c of S.scanned){const b=BRG[c];out.push({nama:b.nama,src:(b.kat==='SPAREPART'?'Sparepart wajib':isBenefit(b)?'Benefit MFlash Care':'Bundling')+' · scan '+c,h:b.h,kode:c,ben:isBenefit(b)})}
  return out;
}
const total=it=>it.reduce((a,b)=>a+b.h,0);
function cek(forFaktur,kr){
  const f=S.f,c=[];const hp=f.hp.replace(/\D/g,'');const k=KR[kr];
  c.push([!!f.pel,'1. Customer dipilih dari daftar pelanggan Accurate']);
  c.push([/^08\d{8,11}$/.test(hp),'2. No. HP valid (08…, 10–13 digit)']);
  c.push([!!f.teknisi,'3. Nama teknisi']);
  c.push([!!f.admin.trim(),'4. Nama admin']);
  c.push([!!kr&&(!k.sub||!!f.sub),'5. Kerusakan utama'+(k&&k.sub?' + jenis flexible':'')]);
  c.push([!!f.status,'6. Status pengerjaan']);
  c.push([!!f.kategori,'7. Kategori service']);
  c.push([!!effMerk(),'8. Merk unit']);
  c.push([f.unit.trim().length>=2,'9. Tipe unit']);
  c.push([f.nopin||f.pin.trim().length>0,'10. PIN / pola (atau centang tanpa PIN)']);
  c.push([f.dp!==''&&Number(f.dp)>=0,'11. DP (isi 0 bila tidak ada)']);
  c.push([f.kl.length>0,'12. Kelengkapan unit']);
  c.push([f.ket.trim().length>=3,'13. Keterangan']);
  if(!forFaktur)return c;
  const part=k&&k.part;
  if(part)c.push([S.scanned.some(x=>BRG[x].kat==='SPAREPART'),`Sparepart ${PARTNAME[part]} ${unitName(f.unit)} sudah di-scan`]);
  const it=items(kr);const tot=total(it);
  if(tot>BATAS_BUNDLING)c.push([S.scanned.some(x=>BRG[x].kat==='AKSESORIS'&&!isBenefit(BRG[x])),'Bundling aksesoris sudah di-scan (nota di atas Rp 50.000)']);
  if(k&&benefitSum()>0)c.push([benefitSum()<=qcOf(k),`Benefit MFlash Care ${rp(benefitSum())} tidak melebihi Jasa QC ${rp(qcOf(k))}`]);
  if(f.dp!==''&&Number(f.dp)>0)c.push([Number(f.dp)<=tot,`DP ${rp(f.dp)} tidak melebihi total ${rp(tot)}`]);
  if(S.view==='lanjut'){const pp=ppById(S.selPP);if(pp&&pp.kr!==kr)c.push([S.setuju,'Customer setuju perubahan kerusakan'])}
  return c;
}

/* ===== Scan: satu pintu, cocok kode barang ===== */
let keyT=[];
function scan(code,sim){
  code=String(code||'').trim().toUpperCase();
  const bad=m=>{S.msg={bad:1,t:m};log('Scan ditolak',code||'-',m.slice(0,120));paintAny()};
  if(!code)return;
  if(!sim&&keyT.length>=4){const gap=(keyT[keyT.length-1]-keyT[0])/(keyT.length-1);if(gap>45)return bad('Terdeteksi ketik manual. Barang hanya boleh masuk lewat scanner barcode.')}
  const b=BRG[code];
  if(S.view==='jual'){
    if(!b)return bad(`Kode ${code} tidak terdaftar di Persediaan Accurate.`);
    if(b.kat==='SPAREPART')return bad(`${b.nama} adalah sparepart, tidak dijual lewat Pesanan Penjualan.`);
    const used=S.j.items.filter(x=>x.code===code).length;
    if(b.stok<=0)return bad(`${b.nama} stok habis.`);
    if(used>=b.stok)return bad(`Stok ${b.nama} hanya ${b.stok}.`);
    S.j.items.push({id:String(Date.now())+Math.floor(Math.random()*1000),code,imei:''});
    S.msg={t:`✓ ${b.nama} masuk (${rp(b.h)}).${needImei(b)?' Isi IMEI / no. seri.':''}`};log('Scan diterima',code,'OK');paintJ();return;
  }
  const kr=S.f.kr,u=S.f.unit;
  if(!u||!kr)return bad('Pilih tipe unit dan kerusakan dulu sebelum scan.');
  if(!b)return bad(`Kode ${code} tidak terdaftar di Persediaan Accurate.`);
  if(S.scanned.includes(code))return bad(`${b.nama} sudah di-scan.`);
  if(b.kat==='SPAREPART'){
    const need=KR[kr].part;
    if(!need)return bad(`Kerusakan ${kr} adalah jasa tanpa sparepart.`);
    if(b.part!==need)return bad(`${b.nama} bukan sparepart untuk kerusakan ${kr}.`);
    if(!cocokUnit(b.nama,u))return bad(`${b.nama} tidak cocok dengan unit ${unitName(u)}.`);
    if(S.scanned.some(x=>BRG[x].kat==='SPAREPART'))return bad('Sparepart untuk kerusakan ini sudah ada.');
  }else{
    if(isBenefit(b)){
      if(b.stok<=0)return bad(`${b.nama} stok habis.`);
      const qc=qcOf(KR[kr]),nb=benefitSum()+b.h;
      if(nb>qc)return bad(`Benefit MFlash Care ${rp(nb)} melebihi Jasa QC ${rp(qc)}. Benefit mengurangi Jasa QC, jadi tidak boleh lebih besar darinya.`);
    }else{
      const list=bundling(u);const alts=list.filter(x=>BRG[x].stok<=0).map(x=>ALT[x]).filter(Boolean);
      if(list.includes(code)&&b.stok<=0)return bad(`${b.nama} stok habis.${ALT[code]?` Scan alternatif: ${ALT[code]} (${BRG[ALT[code]].nama}).`:''}`);
      if(!list.includes(code)&&!alts.includes(code))return bad(`${b.nama} tidak ada di saran bundling untuk ${unitName(u)}.`);
    }
  }
  S.scanned.push(code);S.msg={t:`✓ ${b.nama} masuk${isBenefit(b)?' sebagai Benefit MFlash Care, Jasa QC berkurang '+rp(b.h):''} (${rp(b.h)}).`};log('Scan diterima',code,'OK');paint();
}

/* ===== Aksi service (semua lewat server) ===== */
function svcPayload(){
  const f=S.f,kr=f.kr;const it=items(kr);
  const form={...f,kl:[...f.kl]};delete form.pin;
  return {pelanggan:f.pel,nama:f.nama.trim(),hp:f.hp.replace(/\D/g,''),admin:f.admin.trim(),merk:effMerk(),unit:unitName(f.unit),
    kerusakan:kr+(f.sub?' '+f.sub:''),teknisi:f.teknisi,status:f.status,kategori:f.kategori,
    pin:f.nopin?'':f.pin,tanpaPin:!!f.nopin,dp:Number(f.dp||0),kelengkapan:[...f.kl],ket:f.ket.trim(),form,
    items:it.map(i=>({kode:i.kode||i.nama,nama:i.nama,harga:i.h})),total:total(it)};
}
async function jalankan(fn){
  if(S.busy)return;S.busy=true;paintAny();
  try{await fn();await loadData()}catch(e){flash(e.message,1)}
  S.busy=false;render();
}
function kirim(){
  const kr=S.f.kr;const ff=S.mode==='ppf'||S.view==='lanjut';
  if(cek(ff,kr).some(x=>!x[0]))return;
  jalankan(async()=>{
    const p=svcPayload();let t;
    if(S.view==='lanjut'){
      const r=await api('faktur_dari_pp',{...p,ppId:S.selPP});
      t=r.menunggu?'Faktur diajukan dan menunggu persetujuan Store Leader.':`Faktur ${r.no} dibuat di Accurate.`;
    }else if(S.mode==='ppf'){
      const r=await api('buat_pp_faktur',p);
      t=`${r.pp.no} dibuat. `+(r.faktur.menunggu?'Faktur menunggu persetujuan Store Leader.':`Faktur ${r.faktur.no} dibuat.`);
    }else{
      const r=await api('buat_pp',p);t=`${r.no} dibuat di Accurate. Lanjutkan ke faktur dari menu Lanjutkan PP setelah unit dicek.`;
    }
    flash(t);S.f=blank();S.scanned=[];S.setuju=false;S.selPP=null;
  });
}

/* ===== Penjualan: Pesanan Penjualan -> Faktur, IMEI wajib ===== */
const jTotal=()=>S.j.items.reduce((a,x)=>a+BRG[x.code].h,0);
function otherImei(){const s=new Set();for(const p of S.pj)for(const x of p.items)if(x.imei)s.add(x.imei.toUpperCase());return s}
function cekJ(){
  const j=S.j,c=[];const hp=j.hp.replace(/\D/g,'');
  c.push([!!j.pel,'Customer dipilih dari daftar pelanggan Accurate']);
  c.push([/^08\d{8,11}$/.test(hp),'No. HP valid (08…, 10–13 digit)']);
  c.push([!!j.admin.trim(),'Nama admin']);
  c.push([!!j.kat,'Kategori penjualan']);
  c.push([j.items.length>0,'Barang sudah di-scan']);
  const need=j.items.filter(x=>needImei(BRG[x.code]));const good=need.filter(x=>imeiOK(BRG[x.code],x.imei));
  if(need.length)c.push([good.length===need.length,`IMEI / no. seri valid (${good.length} dari ${need.length} barang)`]);
  const vals=need.map(x=>x.imei.trim().toUpperCase()).filter(Boolean);const oth=otherImei();
  c.push([new Set(vals).size===vals.length&&!vals.some(v=>oth.has(v)),'IMEI / no. seri tidak ganda atau sudah pernah dijual']);
  return c;
}
function kirimJ(){
  if(cekJ().some(x=>!x[0]))return;
  jalankan(async()=>{
    const j=S.j;
    const r=await api('buat_ps',{pelanggan:j.pel,nama:j.nama.trim(),hp:j.hp.replace(/\D/g,''),admin:j.admin.trim(),kategori:j.kat,ket:j.ket.trim(),total:jTotal(),
      items:j.items.map(x=>{const g=BRG[x.code];return {kode:x.code,nama:g.nama,harga:g.h,imei:x.imei.trim().toUpperCase(),perluImei:needImei(g),gadget:g.kat==='GADGET',jenis:g.jenis||''}})});
    S.notaPS=r.no;S.j=blankJ();flash(`${r.no} dibuat di Accurate. Ajukan faktur dari daftar di bawah.`);
  });
}
function ajukanJ(id){
  const ps=S.pj.find(p=>p.id===id);if(!ps||ps.status!=='open')return;
  jalankan(async()=>{
    const r=await api('faktur_dari_ps',{psId:id});
    flash(r.menunggu?`Faktur untuk ${ps.no} menunggu persetujuan Store Leader.`:`Faktur ${r.no} dibuat di Accurate.`);
  });
}

/* ===== Tampilan ===== */
function render(){
  const r=$('#root');
  if(!S.user){r.innerHTML=`<div class="glass login"><div class="logo"><b>M</b><span style="font-weight:800">Input Accurate MFlash</span></div>
  <h1 style="font-size:24px">Masuk</h1><p class="kick">Email dipakai sebagai tanda tangan di log aktivitas.</p>
  <form id="lf"><label class="l" for="em">Email</label><input class="i" id="em" type="email" autocomplete="username" placeholder="nama@email.com" required value="${esc(S.loginEmail||'')}">
  <label class="l" for="pw" style="margin-top:12px">Kata sandi</label><input class="i" id="pw" type="password" autocomplete="current-password" required>
  <button class="btn" style="width:100%;margin-top:14px" ${S.loginBusy?'disabled':''}>${S.loginBusy?'Memeriksa…':'Masuk'}</button></form>
  ${S.loginMsg?`<div class="msg ${S.loginMsg.bad?'bad':'ok'}" role="status">${esc(S.loginMsg.t)}</div>`:''}</div>`;return}
  const q=S.queue.length,open=S.pps.filter(p=>p.status==='open').length,oj=S.pj.filter(p=>p.status==='open').length;
  const nav=[['buat','Nota Service'],['lanjut','Lanjutkan PP',open],['jual','Nota Penjualan',oj],...(role()==='SL'?[['acc','Persetujuan SL',q]]:[]),['log','Log Aktivitas'],...(S.kelola?[['user','Pengguna'],['set','Pengaturan Accurate']]:[])];
  r.innerHTML=`<div class="app"><aside class="glass side"><div class="logo"><b>M</b><span style="font-weight:700">Input Accurate</span></div>
  ${nav.map(([k,t,n])=>`<button class="nav ${S.view===k?'on':''}" data-nav="${k}">${t}${n?`<span class="cnt">${n}</span>`:''}</button>`).join('')}
  <div class="me"><strong>${esc(S.user)}</strong>${role()==='SL'?'Store Leader':'Admin'} · ${esc(cabang())}<br><button class="simbtn" style="margin-top:8px" data-out>Keluar</button></div></aside>
  <main id="m"></main></div>`;
  ({buat:vBuat,lanjut:vLanjut,jual:vJual,acc:vAcc,log:vLog,set:vSet,user:vUser})[S.view]();
}
const head=(k,t,extra='')=>{const fl=S.flash;S.flash=null;return `<div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;align-items:flex-end"><div><div class="kick">${k}</div><h1>${t}</h1></div>${extra}</div>
${fl?`<div class="msg ${fl.bad?'bad':'ok'}" role="status" style="margin:0">${esc(fl.t)}</div>`:''}`};
const L=(id,t)=>`<label class="l" for="${id}">${t} <span class="req">*</span></label>`;
const sel=(id,key,opts,val,ph,dis,attr='data-f')=>`<select class="i" id="${id}" ${attr}="${key}" ${dis?'disabled':''}><option value="">${ph}</option>${opts.map(o=>{const [v,t]=Array.isArray(o)?o:[o,o];return `<option value="${esc(v)}" ${val===v?'selected':''}>${esc(t)}</option>`}).join('')}</select>`;

/* Pilih customer dari daftar Pelanggan Accurate (hanya baca, tidak membuat pelanggan) */
const pelField=(id,kind,o,lock)=>o.pel
  ?`<div style="display:flex;gap:6px"><input class="i" id="${id}" value="${esc(o.pel.nama)} · ${esc(o.pel.no)}" readonly>${lock?'':`<button type="button" class="btn sm ghost" data-pelclear="${kind}">Ganti</button>`}</div>`
  :`<input class="i" id="${id}" data-pelq="${kind}" placeholder="Ketik nama / no. HP, lalu pilih" autocomplete="off" value="${esc(o.nama)}"><div class="pelres" id="pr_${kind}"></div>`;
let PT=null,PSEQ=0,PRES=[];
async function cariPel(kind,q){
  const box=document.getElementById('pr_'+kind);if(!box)return;
  if(q.length<2){box.innerHTML='';PRES=[];return}
  const my=++PSEQ;box.innerHTML='<div class="small">Mencari di Accurate…</div>';
  try{
    const r=await api('cari_pelanggan',{q});if(my!==PSEQ)return;
    PRES=r.hasil||[];
    box.innerHTML=PRES.length?PRES.map((p,i)=>`<button type="button" class="simbtn" style="display:block;width:100%;text-align:left;margin-top:4px" data-pelpick="${kind}|${i}">${esc(p.nama)} · ${esc(p.no)}${p.hp?' · '+esc(p.hp):''}</button>`).join('')
      :'<div class="small">Tidak ada di daftar pelanggan Accurate. Buat pelanggannya di Accurate dulu, lalu cari lagi.</div>';
  }catch(er){if(my===PSEQ)box.innerHTML=`<div class="msg bad" style="margin:4px 0 0">${esc(er.message)}</div>`}
}
function formHTML(lock){
  const f=S.f;const dl=UNITS.filter(u=>f.merk==='Lainnya'||u[1]===f.merk).map(u=>u[2]);
  return `<div class="grid3">
   <div>${L('fn','Customer (dari Accurate)')}${pelField('fn','f',f,lock)}</div>
   <div>${L('fh','No. HP')}<input class="i" id="fh" data-f="hp" inputmode="tel" placeholder="08…" value="${esc(f.hp)}" ${lock?'readonly':''}></div>
   <div>${L('fa','Nama admin')}<input class="i" id="fa" data-f="admin" value="${esc(f.admin)}"></div>
   <div>${L('fm','Merk unit')}${sel('fm','merk',MERK,f.merk,'Pilih merk…',lock)}${f.merk==='Lainnya'?`<input class="i" data-f="merkLain" aria-label="Nama merk" placeholder="Ketik nama merk" style="margin-top:8px" value="${esc(f.merkLain)}" ${lock?'readonly':''}>`:''}</div>
   <div>${L('fu','Tipe unit')}<input class="i" id="fu" data-f="unit" list="dltipe" autocomplete="off" placeholder="Ketik tipe, mis. iPhone 14 / A54" value="${esc(f.unit)}" ${lock?'readonly':''}><datalist id="dltipe">${dl.map(x=>`<option value="${esc(x)}">`).join('')}</datalist></div>
   <div>${L('fk','Kategori service')}${sel('fk','kategori',KATEGORI,f.kategori,'Pilih…')}</div>
   <div>${L('ft','Nama teknisi')}${sel('ft','teknisi',TEKNISI,f.teknisi,'Pilih teknisi…')}</div>
   <div>${L('fs','Status pengerjaan')}${sel('fs','status',STATUS,f.status,'Pilih status…')}</div>
   <div>${L('fd','DP (Rp)')}<input class="i" id="fd" data-f="dp" inputmode="numeric" placeholder="0 bila tidak ada" value="${esc(f.dp)}"></div>
   <div style="grid-column:1/-1">${L('fp','PIN / pola kunci')}<div style="display:flex;gap:14px;flex-wrap:wrap;align-items:center"><input class="i" id="fp" data-f="pin" autocomplete="off" style="flex:1 1 220px" value="${esc(f.pin)}" ${f.nopin?'disabled':''}><label class="toggle" style="font-weight:500"><input type="checkbox" id="nopin" ${f.nopin?'checked':''}>Unit tanpa PIN / pola</label></div></div></div>`;
}
function krBlock(lbl){
  const ks=Object.keys(KR).filter(k=>jenisOK(k));const k=KR[S.f.kr];
  return `<div style="margin-top:14px"><div class="l">${lbl} <span class="req">*</span></div><div class="chips">${ks.map(x=>`<button class="chip ${S.f.kr===x?'on':''}" data-kr="${esc(x)}">${x}</button>`).join('')}</div>
  ${k&&k.sub?`<div class="l" style="margin-top:12px">Jenis flexible <span class="req">*</span></div><div class="chips">${k.sub.map(s=>`<button class="chip ${S.f.sub===s?'on':''}" data-sub="${esc(s)}">${s}</button>`).join('')}</div>`:''}
  <div class="small" style="margin-top:8px">${k?(k.part?'Kerusakan ini wajib sparepart (scan barcode).':'Kerusakan ini jasa tanpa sparepart wajib.')+' ':''}Service tidak perlu input IMEI.</div></div>
  <div style="margin-top:14px"><div class="l">Kelengkapan unit <span class="req">*</span></div><div class="chips">${KL.map(x=>`<button class="chip ${S.f.kl.includes(x)?'on':''}" data-kl="${esc(x)}">${x}</button>`).join('')}</div></div>
  <div style="margin-top:14px">${L('fq','Keterangan')}<textarea class="i" id="fq" data-f="ket" placeholder="Keluhan, kondisi fisik, catatan teknisi…">${esc(S.f.ket)}</textarea></div>`;
}

function vBuat(){
  const ff=S.mode==='ppf';
  $('#m').innerHTML=head('Nota Service',ff?'Pengiriman Pesanan + Faktur':'Pengiriman Pesanan saja',`<div class="seg" role="tablist"><button class="${!ff?'on':''}" data-mode="pp">PP saja</button><button class="${ff?'on':''}" data-mode="ppf">PP + Faktur</button></div>`)+
  `<div class="row"><div class="grow"><section class="glass card"><h2>Yang diisi admin</h2>${formHTML(false)}${krBlock('Kerusakan utama')}</section>
  ${ff?'<div id="brg"></div>':`<section class="glass card"><p class="small" style="margin:0">PP cukup 13 isian wajib di atas. Barang, sparepart, dan bundling dicek saat lanjut ke faktur.</p></section>`}</div>
  <div class="aside" id="side"></div></div>`;
  paint();
}
function vLanjut(){
  const open=S.pps.filter(p=>p.status==='open');
  const pp=ppById(S.selPP);
  $('#m').innerHTML=head('Lanjutkan PP','Pengiriman Pesanan → Faktur')+
  `<section class="glass card"><h2>PP yang belum difakturkan</h2>${open.length?`<div class="list">${open.map(p=>`<div class="li ${p.id===S.selPP?'sel':''}"><div><b>${esc(p.no)}</b> · ${esc(p.nama)} · ${esc(unitName(p.unit))}<div class="small">Kerusakan awal: ${esc(p.kr)} · ${esc(p.t)} · ${esc(p.by)}</div></div><button class="btn sm ${p.id===S.selPP?'':'ghost'}" data-pp="${esc(p.id)}">${p.id===S.selPP?'Dipilih':'Pilih'}</button></div>`).join('')}</div>`:'<div class="empty">Belum ada PP terbuka. Buat dulu di menu Nota Service → PP saja.</div>'}</section>`+
  (pp?`<div class="row"><div class="grow"><section class="glass card"><h2>${esc(pp.no)} · data & kerusakan akhir</h2>${formHTML(true)}${krBlock('Kerusakan akhir (hasil cek)')}
   ${pp.kr!==S.f.kr&&S.f.kr?`<div class="msg ok" style="margin-top:12px">Kerusakan berubah: <b>${esc(pp.kr)}</b> → <b>${esc(S.f.kr)}</b>. Item menyesuaikan otomatis. <label class="toggle" style="margin-top:8px;font-weight:500"><input type="checkbox" id="setuju" ${S.setuju?'checked':''}>Customer sudah setuju perubahan dan biayanya</label></div>`:''}</section><div id="brg"></div></div><div class="aside" id="side"></div></div>`:'');
  if(pp)paint();
}
const scanBox=()=>`<div class="scan"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M10 8v8M13 8v8M17 8v8"/></svg>
    <input id="sc" aria-label="Scan barcode barang" placeholder="Arahkan scanner ke barcode…" autocomplete="off"></div>${S.msg?`<div class="msg ${S.msg.bad?'bad':'ok'}" role="status">${esc(S.msg.t)}</div>`:''}`;
const simBtns=a=>!CFG.UJI?'':`<div style="margin-top:14px;border-top:1px dashed #C9CCD1;padding-top:10px"><div class="small" style="margin-bottom:6px">Mode uji: simulasi scanner (matikan dengan UJI:false di config.js sebelum dipakai cabang):</div><div>${a.filter((v,i,x)=>x.indexOf(v)===i).map(c=>`<button class="simbtn" data-sim="${esc(c)}">${esc(c)}</button>`).join('')}</div></div>`;
const sideCard=(c,btn,extra,ok)=>{const n=c.filter(x=>x[0]).length;return `<section class="glass card"><h2>Cek SOP sebelum kirim</h2><div class="small">${n} dari ${c.length} terpenuhi</div><div class="prog"><i style="width:${Math.round(n/c.length*100)}%"></i></div>${c.map(([v,t])=>`<div class="chk ${v?'':'no'}"><i>${v?'✓':'!'}</i><span>${esc(t)}</span></div>`).join('')}${extra}
  <button class="btn" id="go" style="width:100%;margin-top:14px" ${ok&&!S.busy?'':'disabled'}>${S.busy?'Mengirim…':btn}</button>
  <p class="small" style="margin:10px 0 0">${ok?'Tercatat atas nama '+esc(S.user)+'.':'Tombol terkunci sampai semua cek terpenuhi.'}</p></section>`};

function paint(){
  const ff=S.view==='lanjut'||S.mode==='ppf';const kr=S.f.kr;
  const b=$('#brg');
  if(b&&ff){
    const it=items(kr);const u=S.f.unit;const cu=kodeUnit(u);const list=bundling(u);const part=(KR[kr]||{}).part;
    b.innerHTML=`<section class="glass card"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><h2>Barang & jasa</h2><span class="tag">Terkunci · tidak bisa diketik</span></div>
    ${scanBox()}
    <div style="overflow-x:auto;margin-top:12px"><table class="stack"><thead><tr><th style="width:44%">Barang / jasa</th><th style="width:34%">Masuk lewat</th><th class="r" style="width:22%">Subtotal</th></tr></thead><tbody>
    ${it.length?it.map(x=>`<tr><td><b>${esc(x.nama)}</b></td><td><span class="tag ${x.auto?'':'dark'}">${esc(x.src)}</span>${x.kode?` <button class="simbtn" data-del="${esc(x.kode)}" aria-label="Hapus ${esc(x.nama)}">Hapus</button>`:''}</td><td class="r">${rp(x.h)}</td></tr>`).join(''):`<tr><td colspan="3" class="small">Pilih kerusakan untuk memunculkan jasa otomatis.</td></tr>`}
    </tbody><tfoot><tr><td>Total</td><td></td><td class="r">${rp(total(it))}</td></tr></tfoot></table></div>
    ${benefitRule()?`<div class="small" style="margin-top:12px">Benefit MFlash Care (${esc(S.f.kategori)}): ${benefitRule().ket}. Harganya mengurangi Jasa QC, total nota tetap sama.</div>`:''}
    ${u?`<h2 style="margin-top:16px">Saran bundling SOP · ${esc(unitName(u))}</h2><div class="bund">${list.map((c,i)=>{const x=BRG[c],got=S.scanned.includes(c),out=x.stok<=0,a=ALT[c],ag=a&&S.scanned.includes(a);
      return `<div class="bc ${got||ag?'got':''} ${out?'out':''}"><span class="small">Bundling ${'ABC'[i]}${got||ag?' · sudah di-scan ✓':out?' · stok habis':''}</span><b style="${out?'text-decoration:line-through;color:var(--sub)':''}">${esc(x.nama)}</b><span class="small">${esc(c)} · ${rp(x.h)}</span>${out&&a?`<div style="margin-top:4px">Alternatif: <b style="display:inline">${esc(BRG[a].nama)}</b> <span class="small">${esc(a)}</span></div>`:''}</div>`}).join('')}</div>`:''}
    ${simBtns(u?[part&&cu?`SP-${part}-${cu}`:'SP-LCD-IP14','SP-LCD-IP13',...list,...list.map(x=>ALT[x]).filter(Boolean),'LUNA-TG-IP13','BEN-STK-01','BEN-MP-01','XX-123']:['SP-LCD-IP14','LUNA-TG-IP14'])}</section>`;
  }
  const s=$('#side');if(!s)return;
  const c=cek(ff,kr);const ok=c.every(x=>x[0]);
  s.innerHTML=sideCard(c,ff?(S.wajibSL?'Ajukan ke Store Leader':'Kirim ke Accurate'):'Buat Pengiriman Pesanan',
   `<div style="border-top:1px solid var(--line);margin-top:10px;padding-top:10px;font-size:14px">
   ${S.view==='lanjut'?'':`<div style="display:flex;justify-content:space-between"><span class="small">Pengiriman Pesanan</span><b>Langsung dibuat</b></div>`}
   ${ff?`<div style="display:flex;justify-content:space-between"><span class="small">Faktur Penjualan</span><b>${S.wajibSL?'Tunggu Store Leader':'Langsung dibuat'}</b></div>`:''}</div>`,ok);
}

/* --- Penjualan --- */
function vJual(){
  const open=S.pj.filter(p=>p.status==='open');const j=S.j;
  $('#m').innerHTML=head('Nota Penjualan · gadget / aksesoris','Pesanan Penjualan → Faktur',`<span class="tag dark">IMEI wajib</span>`)+
  `<div class="row"><div class="grow"><section class="glass card"><h2>Data pesanan</h2><div class="grid3">
   <div>${L('jn','Customer (dari Accurate)')}${pelField('jn','j',j,false)}</div>
   <div>${L('jh','No. HP')}<input class="i" id="jh" data-j="hp" inputmode="tel" placeholder="08…" value="${esc(j.hp)}"></div>
   <div>${L('ja','Nama admin')}<input class="i" id="ja" data-j="admin" value="${esc(j.admin)}"></div>
   <div>${L('jk','Kategori penjualan')}${sel('jk','kat',KATJUAL,j.kat,'Pilih…',false,'data-j')}</div></div>
   <div style="margin-top:14px"><label class="l" for="jq">Keterangan</label><textarea class="i" id="jq" data-j="ket" placeholder="Catatan penjualan (opsional)">${esc(j.ket)}</textarea></div></section>
   <div id="brg"></div>
   <section class="glass card"><h2>Pesanan penjualan menunggu faktur</h2>${open.length?`<div class="list">${open.map(p=>`<div class="li"><div style="flex:1 1 300px"><b>${esc(p.no)}</b> · ${esc(p.nama)} · ${esc(p.kat)}<div class="small">${p.items.map(x=>esc(x.nama)+(x.imei?' ['+esc(x.imei)+']':'')).join(' · ')} — <b>${rp(p.total)}</b></div><div class="small">${esc(p.by)} · ${esc(p.t)}</div></div><button class="btn sm ghost" data-nota="${esc(p.no)}">Lihat nota</button><button class="btn sm" data-psf="${esc(p.id)}" ${S.busy?'disabled':''}>${S.wajibSL?'Ajukan faktur ke SL':'Buat faktur'}</button></div>`).join('')}</div>`:'<div class="empty">Belum ada pesanan penjualan terbuka.</div>'}</section>${notaJ()}</div>
  <div class="aside" id="side"></div></div>`;
  paintJ();
}
function notaJ(){
  const p=S.pj.find(x=>x.no===S.notaPS);if(!p)return '';
  return `<section class="glass card"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><h2>Nota Penjualan</h2><span class="tag">Ringkasan · bukan dokumen Accurate</span></div>
  <div style="background:#fff;border:1px solid var(--line);border-radius:12px;padding:16px 18px"><div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px"><b style="font-size:18px">MFlash</b><div class="small" style="text-align:right"><b style="color:var(--ink)">${esc(p.no)}</b><br>${esc(p.t)}</div></div>
  <div class="small" style="margin-top:10px">Customer: <b style="color:var(--ink)">${esc(p.nama)}</b> · ${esc(p.hp)}<br>Kategori: ${esc(p.kat)} · Admin: ${esc(p.admin)}${p.ket?'<br>Ket: '+esc(p.ket):''}</div>
  <div style="overflow-x:auto;margin-top:10px"><table><thead><tr><th>Barang</th><th>IMEI / no. seri</th><th class="r">Harga</th></tr></thead><tbody>${p.items.map(x=>`<tr><td><b>${esc(x.nama)}</b><div class="small">${esc(x.code)}</div></td><td>${esc(x.imei||'-')}</td><td class="r">${rp(x.h)}</td></tr>`).join('')}</tbody><tfoot><tr><td>Total</td><td></td><td class="r">${rp(p.total)}</td></tr></tfoot></table></div></div></section>`;
}
function jSide(){
  const s=$('#side');if(!s)return;const c=cekJ();const ok=c.every(x=>x[0]);
  s.innerHTML=sideCard(c,'Buat Pesanan Penjualan',`<div class="small" style="border-top:1px solid var(--line);margin-top:10px;padding-top:10px">Faktur diajukan setelah pesanan dibuat${S.wajibSL?' dan perlu persetujuan Store Leader':''}.</div>`,ok);
}
function paintJ(){
  const b=$('#brg');
  if(b){
    const its=S.j.items;const oth=otherImei();
    b.innerHTML=`<section class="glass card"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><h2>Barang</h2><span class="tag">Barang hanya lewat scan · IMEI diisi per unit</span></div>
    ${scanBox()}
    <div style="overflow-x:auto;margin-top:12px"><table class="stack"><thead><tr><th style="width:40%">Barang</th><th style="width:36%">IMEI / no. seri</th><th class="r" style="width:24%">Subtotal</th></tr></thead><tbody>
    ${its.length?its.map(x=>{const g=BRG[x.code];const n=needImei(g);const bad=n&&x.imei&&(!imeiOK(g,x.imei)||oth.has(x.imei.trim().toUpperCase()));
      return `<tr><td><b>${esc(g.nama)}</b><div class="small">${esc(x.code)}</div></td><td>${n?`<input class="i ${bad?'bad-in':''}" data-imei="${esc(x.id)}" aria-label="IMEI atau nomor seri ${esc(g.nama)}" inputmode="${g.kat==='GADGET'&&g.jenis==='hp'?'numeric':'text'}" maxlength="20" placeholder="${g.kat==='GADGET'&&g.jenis==='hp'?'15 digit IMEI':'No. seri'}" value="${esc(x.imei)}">`:`<span class="tag">Tanpa IMEI</span>`}</td><td class="r">${rp(g.h)} <button class="simbtn" data-jdel="${esc(x.id)}" aria-label="Hapus ${esc(g.nama)}">Hapus</button></td></tr>`}).join(''):`<tr><td colspan="3" class="small">Scan barang untuk memulai.</td></tr>`}
    </tbody><tfoot><tr><td>Total</td><td></td><td class="r">${rp(jTotal())}</td></tr></tfoot></table></div>
    ${simBtns(['GDG-IP14-128','GDG-LNV3-512','AKS-TWS-01','LUNA-TG-IP14','SP-LCD-IP14','XX-123'])}</section>`;
  }
  jSide();
}

function vAcc(){
  const qi=q=>{
    if(q.type==='jual')return {t:`${esc(q.nama)} · ${esc(q.kat||'Penjualan')} · ${q.items.length} barang`,d:q.items.map(i=>esc(i.nama)+(i.imei?' ['+esc(i.imei)+']':'')).join(' · '),x:''};
    const f=q.f||{};
    return {t:`${esc(f.nama||q.nama)} · ${esc(unitName(f.unit))} · ${esc(f.kr)}${f.sub?' ('+esc(f.sub)+')':''}`,d:q.items.map(i=>esc(i.nama)).join(' · '),x:f.teknisi?`Teknisi ${esc(f.teknisi)} · admin ${esc(f.admin)} · ${esc(f.status)} · ${esc(f.kategori)} · DP ${rp(f.dp||0)}`:''};
  };
  $('#m').innerHTML=head('Persetujuan Store Leader','Faktur menunggu persetujuan')+
  `<section class="glass card"><div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;align-items:center"><div style="flex:1 1 320px"><h2 style="margin-bottom:4px">Wajib persetujuan SL untuk faktur</h2><div class="small">Tahap awal aktif. Matikan nanti kalau otomasi sudah terbukti optimal: faktur langsung terkirim.</div></div>
  <label class="toggle"><input type="checkbox" id="wsl" ${S.wajibSL?'checked':''}>Aktif</label></div></section>
  <section class="glass card">${S.queue.length?`<div class="list">${S.queue.map(q=>{const i=qi(q);return `<div class="li"><div style="flex:1 1 340px"><b>${i.t}</b>
   <div class="small">${i.d} — <b>${rp(q.total)}</b></div>${i.x?`<div class="small">${i.x}</div>`:''}<div class="small">${esc(q.ppNo)} · diajukan ${esc(q.by)} · ${esc(q.t)}</div></div>
   <div style="display:flex;gap:8px"><button class="btn sm ghost" data-rej="${esc(q.id)}" ${S.busy?'disabled':''}>Tolak</button><button class="btn sm" data-ok="${esc(q.id)}" ${S.busy?'disabled':''}>Setujui & kirim</button></div></div>`}).join('')}</div>`:'<div class="empty">Tidak ada faktur yang menunggu.</div>'}</section>`;
}
const KRED_INFO=[['ACCURATE_TOKEN','Token API','Tempel token API','password'],['ACCURATE_SIGNATURE_SECRET','Signature secret','Tempel signature secret','password'],['ACCURATE_CUSTOMER_NO','Nomor customer cadangan (opsional)','kosongkan bila tidak perlu','text']];
function vSet(){
  const st=S.kred;
  const baris=k=>{const d=st&&st.kunci.find(x=>x.kunci===k);return d&&d.terisi?`<span class="tag">Terisi${d.dari==='secret server'?' (secret server)':''}</span>${d.diubah_oleh?` <span class="small">diubah ${esc(d.diubah_oleh)} · ${esc(new Date(d.diubah).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'}))}</span>`:''}`:'<span class="tag bad">Belum diisi</span>'};
  $('#m').innerHTML=head('Pengaturan Accurate','Token API Accurate')+
  `<section class="glass card"><p class="small" style="margin-top:0">Nilai yang disimpan tidak pernah ditampilkan lagi, bahkan ke Anda. Alamat database tidak perlu diisi: aplikasi mengetahuinya sendiri dari token. Satu token hanya berlaku untuk satu database Accurate. Isi hanya kolom yang ingin diganti, kolom kosong tidak diubah. Token hanya dipakai server untuk membuat Pengiriman Pesanan, Pesanan Penjualan, dan Faktur Penjualan baru. Tidak ada fungsi edit atau hapus.</p>
  ${st&&st.uji?'<div class="msg bad" style="margin:0 0 12px">Mode uji aktif: tidak ada yang dikirim ke Accurate.</div>':''}
  <form id="kf" autocomplete="off">${KRED_INFO.map(([k,t,ph,ty])=>`<div style="margin-bottom:12px"><label class="l" for="k_${k}">${t}</label><input class="i" id="k_${k}" data-k="${k}" type="${ty}" placeholder="${ph}" autocomplete="off" spellcheck="false"><div style="margin-top:4px">${baris(k)}</div></div>`).join('')}
  <button class="btn" ${S.busy?'disabled':''}>${S.busy?'Menyimpan…':'Simpan'}</button></form></section>`;
}
const ufBlank=()=>({email:'',role:'ADMIN',cabang:'',aktif:true,kelola:false,edit:false});
function vUser(){
  const u=S.uf||(S.uf=ufBlank()),list=S.users||[];
  const cab=[...new Set(list.map(x=>x.cabang))].sort();
  const pw=S.tmpPw?`<div class="msg ok" style="margin:0 0 12px">Kata sandi sementara untuk <b>${esc(S.tmpPw.email)}</b>: <code style="font-size:16px;user-select:all">${esc(S.tmpPw.pw)}</code><div class="small">Hanya tampil sekali. Sampaikan ke pengguna dan minta diganti.</div></div>`:'';
  $('#m').innerHTML=head('Panel admin','Pengguna dan hak akses')+pw+
  `<section class="glass card"><h2>${u.edit?'Ubah pengguna':'Tambah pengguna'}</h2>
  <form id="uf" autocomplete="off"><div class="grid3">
   <div><label class="l" for="u_email">Email <span class="req">*</span></label><input class="i" id="u_email" data-u="email" type="email" value="${esc(u.email)}" ${u.edit?'readonly':''} placeholder="nama@email.com"></div>
   <div><label class="l" for="u_role">Peran <span class="req">*</span></label><select class="i" id="u_role" data-u="role"><option value="ADMIN" ${u.role==='ADMIN'?'selected':''}>Admin</option><option value="SL" ${u.role==='SL'?'selected':''}>Store Leader</option></select></div>
   <div><label class="l" for="u_cabang">Cabang <span class="req">*</span></label><input class="i" id="u_cabang" data-u="cabang" list="dlcab" value="${esc(u.cabang)}" placeholder="mis. Pejaten"><datalist id="dlcab">${cab.map(c=>`<option value="${esc(c)}">`).join('')}</datalist></div>
  </div>
  <div style="display:flex;flex-wrap:wrap;gap:18px;margin:12px 0"><label class="toggle"><input type="checkbox" data-u="aktif" ${u.aktif?'checked':''}>Aktif</label>
   <label class="toggle"><input type="checkbox" data-u="kelola" ${u.kelola?'checked':''}>Pengelola (akses penuh: panel pengguna dan Pengaturan Accurate)</label></div>
  <div style="display:flex;gap:8px"><button class="btn" ${S.busy?'disabled':''}>${S.busy?'Menyimpan…':(u.edit?'Simpan perubahan':'Tambah pengguna')}</button>${u.edit?'<button type="button" class="btn ghost" data-ubatal>Batal</button>':''}</div>
  <p class="small" style="margin-bottom:0">Pengguna baru langsung mendapat akun login dengan kata sandi sementara. Tidak ada tombol hapus: untuk mencabut akses, hapus centang Aktif.</p></form></section>
  <section class="glass card"><h2>Daftar pengguna (${list.length})</h2>${list.length?`<div style="overflow:auto"><table><thead><tr><th>Email</th><th>Peran</th><th>Cabang</th><th>Status</th><th>Akses</th><th></th></tr></thead><tbody>
  ${list.map(x=>`<tr><td><b>${esc(x.email)}</b></td><td>${x.role==='SL'?'Store Leader':'Admin'}</td><td>${esc(x.cabang)}</td><td><span class="tag ${x.aktif?'':'bad'}">${x.aktif?'Aktif':'Nonaktif'}</span></td><td>${x.kelola_kredensial?'<span class="tag dark">Pengelola</span>':''}</td>
  <td style="white-space:nowrap"><button class="btn sm ghost" data-uedit="${esc(x.email)}">Ubah</button> ${S.rs===x.email?`<button class="btn sm" data-ureset2="${esc(x.email)}">Ya, reset sandi</button>`:`<button class="btn sm ghost" data-ureset="${esc(x.email)}">Reset sandi</button>`}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">Belum ada pengguna.</div>'}</section>`;
}
function vLog(){
  $('#m').innerHTML=head('Log Aktivitas','Siapa mengajukan apa')+
  `<section class="glass card"><p class="small" style="margin-top:0">Log hanya bisa ditambah, tidak bisa diedit atau dihapus. PIN / pola customer tidak pernah dicatat. ${role()==='SL'?'Menampilkan seluruh aktivitas cabang '+esc(cabang())+'.':'Menampilkan aktivitas Anda.'}</p>${S.log.length?`<div style="overflow-x:auto"><table class="stack"><thead><tr><th style="width:15%">Waktu</th><th style="width:25%">Email</th><th style="width:20%">Aksi</th><th style="width:20%">Dokumen</th><th style="width:20%">Status</th></tr></thead><tbody>
  ${S.log.map(l=>`<tr><td class="small" style="white-space:nowrap">${esc(l.t)}</td><td><b>${esc(l.by)}</b></td><td>${esc(l.aksi)}</td><td>${esc(l.dok)}</td><td><span class="tag ${/ditolak/i.test(l.aksi+l.status)?'bad':''}">${esc(l.status)}</span></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">Belum ada aktivitas.</div>'}</section>`;
}

/* ===== Event ===== */
function reset(){S.notaPS=null;S.f=blank();S.j=blankJ();S.scanned=[];S.msg=null;S.selPP=null;S.setuju=false}
document.addEventListener('click',async e=>{
  const t=e.target.closest('button');if(!t)return;const d=t.dataset;
  if('out' in d){await sb.auth.signOut();S.user=null;S.me=null;S.kelola=false;S.kred=null;S.loginMsg=null;sessionStorage.removeItem('inacc-login');render();return}
  if(d.uedit){const x=(S.users||[]).find(y=>y.email===d.uedit);if(x){S.uf={email:x.email,role:x.role,cabang:x.cabang,aktif:x.aktif,kelola:x.kelola_kredensial,edit:true};S.tmpPw=null;S.rs=null;render();window.scrollTo(0,0)}return}
  if(d.ubatal){S.uf=ufBlank();render();return}
  if(d.ureset){S.rs=d.ureset;render();return}
  if(d.ureset2){if(S.busy)return;S.busy=true;S.rs=null;S.tmpPw=null;render();
    try{const r=await api('user_reset',{email:d.ureset2},false,true);S.tmpPw={email:d.ureset2,pw:r.sandi};flash('Kata sandi direset.')}catch(er){flash(er.message,1)}
    S.busy=false;render();return}
  if(d.pelpick){const [k,i]=d.pelpick.split('|');const p=PRES[+i];if(!p)return;const o=k==='j'?S.j:S.f;
    o.pel={no:p.no,nama:p.nama};o.nama=p.nama;if(!o.hp&&p.hp)o.hp=p.hp;PRES=[];k==='j'?vJual():rerender();return}
  if(d.pelclear){const o=d.pelclear==='j'?S.j:S.f;o.pel=null;o.nama='';d.pelclear==='j'?vJual():rerender();return}
  if(d.nav){S.view=d.nav;reset();if(['acc','log','lanjut','jual'].includes(d.nav)){try{await loadData()}catch(er){flash(er.message,1)}}if(d.nav==='set'){try{S.kred=await api('kred_status',{})}catch(er){flash(er.message,1)}}if(d.nav==='user'){S.tmpPw=null;S.rs=null;S.uf=ufBlank();try{S.users=(await api('user_list',{},false,true)).users}catch(er){flash(er.message,1)}}render();return}
  if(d.mode){S.mode=d.mode;S.msg=null;S.scanned=[];render();return}
  if(d.kr){S.f.kr=d.kr;S.f.sub='';S.scanned=S.scanned.filter(c=>BRG[c].kat!=='SPAREPART');S.msg=null;S.setuju=false;rerender();return}
  if(d.sub){S.f.sub=d.sub;document.querySelectorAll('[data-sub]').forEach(b=>b.classList.toggle('on',b.dataset.sub===d.sub));paint();return}
  if(d.kl){let a=S.f.kl;if(d.kl==='Unit saja')a=a.includes(d.kl)?[]:['Unit saja'];else{a=a.filter(x=>x!=='Unit saja');a=a.includes(d.kl)?a.filter(x=>x!==d.kl):[...a,d.kl]}S.f.kl=a;document.querySelectorAll('[data-kl]').forEach(b=>b.classList.toggle('on',a.includes(b.dataset.kl)));paint();return}
  if(d.sim){if(CFG.UJI)scan(d.sim,true);return}
  if(d.del){S.scanned=S.scanned.filter(c=>c!==d.del);log('Barang dihapus dari draft',d.del,'Draft');S.msg=null;paint();return}
  if(d.jdel){S.j.items=S.j.items.filter(x=>x.id!==d.jdel);S.msg=null;paintJ();return}
  if(d.psf){ajukanJ(d.psf);return}
  if(d.nota){S.notaPS=d.nota;vJual();return}
  if(d.pp){const p=ppById(d.pp);if(!p)return;S.selPP=p.id;const f=Object.assign(blank(),p.f||{nama:p.nama,hp:p.hp,unit:p.unit,kr:p.kr});f.pin='';f.kl=Array.isArray(f.kl)?[...f.kl]:[];if(!f.admin)f.admin=nameOf(S.user);S.f=f;S.scanned=[];S.msg=null;S.setuju=false;vLanjut();return}
  if(t.id==='go'){S.view==='jual'?kirimJ():kirim();return}
  if(d.ok||d.rej){
    const id=d.ok||d.rej;
    jalankan(async()=>{
      const r=await api('putuskan',{id,setuju:!!d.ok});
      flash(d.ok?`Faktur ${r.no} dibuat di Accurate.`:'Faktur ditolak dan dikembalikan ke admin.');
    });
  }
});
document.addEventListener('input',e=>{
  const t=e.target,d=t.dataset;
  if(d.u){S.uf=S.uf||ufBlank();S.uf[d.u]=t.type==='checkbox'?t.checked:t.value;return}
  if(d.pelq){clearTimeout(PT);const q=t.value.trim(),k=d.pelq;PT=setTimeout(()=>cariPel(k,q),350);return}
  if(d.imei){const it=S.j.items.find(x=>x.id===d.imei);if(it){it.imei=t.value.trim();jSide()}return}
  if(d.j){S.j[d.j]=t.value;jSide();return}
  const f=d.f;if(!f)return;
  let v=t.value;if(f==='dp'){v=v.replace(/\D/g,'');t.value=v}
  S.f[f]=v;
  if(f==='merk'){rerender();return}
  if(f==='kategori'){S.scanned=[];S.msg=null;if(S.f.kr&&!jenisOK(S.f.kr)){S.f.kr='';S.f.sub=''}rerender();return}
  if(f==='unit'){S.scanned=[];S.msg=null;paint();return}
  paint();
});
document.addEventListener('change',e=>{
  const id=e.target.id;
  if(id==='wsl'){const on=e.target.checked;jalankan(async()=>{await api('set_wajib_sl',{aktif:on});flash(`Wajib persetujuan SL ${on?'diaktifkan':'dinonaktifkan'}.`)});return}
  if(id==='setuju'){S.setuju=e.target.checked;paint();return}
  if(id==='nopin'){S.f.nopin=e.target.checked;if(S.f.nopin)S.f.pin='';rerender()}
});
document.addEventListener('keydown',e=>{if(e.target.id!=='sc')return;if(e.key==='Enter'){e.preventDefault();const v=e.target.value;scan(v,false);keyT=[];const n=$('#sc');if(n){n.value='';n.focus()}return}if(e.key.length===1)keyT.push(performance.now())});
document.addEventListener('paste',e=>{if(e.target.id==='sc'){e.preventDefault();S.msg={bad:1,t:'Tempel teks tidak diizinkan. Gunakan scanner barcode.'};paintAny()}});

/* ===== Login: email + kata sandi (akun dibuat admin sistem di Supabase) ===== */
document.addEventListener('submit',async e=>{
  if(e.target.id==='uf'){e.preventDefault();if(S.busy)return;const u=S.uf||ufBlank();S.busy=true;S.tmpPw=null;render();
    try{const r=await api('user_simpan',{email:u.email,role:u.role,cabang:u.cabang,aktif:u.aktif,kelola:u.kelola},false,true);
      if(r.sandi)S.tmpPw={email:u.email.trim().toLowerCase(),pw:r.sandi};
      flash(r.baru?'Pengguna ditambahkan.':'Perubahan disimpan.');S.uf=ufBlank();S.users=(await api('user_list',{},false,true)).users}catch(er){flash(er.message,1)}
    S.busy=false;render();return}
  if(e.target.id==='kf'){e.preventDefault();
    const d={};document.querySelectorAll('#kf [data-k]').forEach(i=>{if(i.value.trim())d[i.dataset.k]=i.value.trim()});
    if(!Object.keys(d).length){flash('Isi minimal satu kolom.',1);render();return}
    if(S.busy)return;S.busy=true;render();
    try{const r=await api('kred_simpan',d);flash('Tersimpan: '+r.diubah.join(', ')+'.');S.kred=await api('kred_status',{})}catch(er){flash(er.message,1)}
    S.busy=false;render();return}
  if(e.target.id!=='lf')return;e.preventDefault();
  const v=$('#em').value.trim().toLowerCase(),pw=$('#pw').value;
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)||!pw)return;
  S.loginBusy=true;S.loginMsg=null;S.loginEmail=v;render();
  const {error}=await sb.auth.signInWithPassword({email:v,password:pw});
  S.loginBusy=false;
  if(error){S.loginMsg={bad:1,t:/invalid login/i.test(error.message)?'Email atau kata sandi salah.':'Gagal masuk: '+error.message};render()}
  // bila berhasil, onAuthStateChange memuat sesi
});
async function onSession(ses){
  if(!ses){S.user=null;S.me=null;render();return}
  const email=String(ses.user.email||'').toLowerCase();
  if(S.user===email)return;
  const {data}=await sb.rpc('inacc_me');const me=data&&data[0];
  if(!me){await sb.auth.signOut();S.user=null;S.me=null;S.loginMsg={bad:1,t:`Email ${email} belum terdaftar di aplikasi. Hubungi admin sistem.`};render();return}
  S.user=email;S.me=me;try{const {data:kk}=await sb.rpc('inacc_kelola');S.kelola=kk===true}catch(e){S.kelola=false}S.kred=null;S.f=blank();S.j=blankJ();
  try{await loadData()}catch(er){flash('Gagal memuat data: '+er.message,1)}
  if(!sessionStorage.getItem('inacc-login')){sessionStorage.setItem('inacc-login','1');log('Login',email,'Masuk')}
  render();
}
sb.auth.onAuthStateChange((ev,ses)=>{if(ev==='INITIAL_SESSION'||ev==='SIGNED_IN'||ev==='SIGNED_OUT')setTimeout(()=>onSession(ses),0)});
setInterval(async()=>{if(S.user&&!S.busy&&(S.view==='acc'||S.view==='log')){try{await loadData();if(!document.activeElement||document.activeElement===document.body)render()}catch(e){}}},30000);
render();
})();
