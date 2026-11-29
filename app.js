const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const app = document.getElementById("app");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt = d => new Date(d).toLocaleString("th-TH");
const STATUS = { active: "กำลังใช้งาน", maintenance: "ปิดปรับปรุง" };
const rnd = (a, b, d = 1) => +(a + Math.random() * (b - a)).toFixed(d);

async function home() {
  app.innerHTML = "<p class='mute'>กำลังโหลด...</p>";
  const { data, error } = await sb.from("greenhouses").select("*").order("greenhouse_id");
  if (error) return app.innerHTML = `<p class="msg">เชื่อมต่อ Supabase ไม่ได้: ${esc(error.message)}<br>ตรวจสอบ config.js และรัน schema.sql แล้วหรือยัง</p>`;
  if (!data.length) return app.innerHTML = `<div class="welcome"><h2>ยินดีต้อนรับสู่ IoT Smart Farm</h2></div><div class="card empty"><h1>ยังไม่มีการสร้างฟาร์ม</h1>
    <a class="btn" href="#/create">+ สร้างฟาร์ม</a></div>`;
  app.innerHTML = `<div class="welcome"><h2>ยินดีต้อนรับสู่ IoT Smart Farm</h2><p>ระบบบันทึกและติดตามสภาพแวดล้อมในโรงเรือน ดูฟาร์มที่สร้างไว้ได้ด้านล่าง หรือสร้างฟาร์มใหม่</p></div>
  <div class="row"><h1>ฟาร์มของฉัน</h1><a class="btn" href="#/create">+ สร้างฟาร์ม</a></div>
  <div class="grid">${data.map(g => `<a class="card" href="#/farm/${g.greenhouse_id}"><h3>${esc(g.name)}</h3>
  <div class="mute">พืช: ${esc(g.crop_type)} · ${g.area_sqm} ตร.ม.</div>
  <p><span class="tag">${STATUS[g.status]}</span></p></a>`).join("")}</div>`;
}

function devRow() {
  const d = document.createElement("div"); d.className = "dev";
  d.innerHTML = `<label>ชื่ออุปกรณ์<input name="dn" required placeholder="DHT22_01"></label>
  <label>ประเภท<select name="dt"><option value="sensor">sensor</option><option value="actuator">actuator</option></select></label>
  <label>GPIO Pin<input name="gp" required placeholder="GPIO4"></label>
  <label>วันที่ติดตั้ง<input name="di" type="date" required value="${new Date().toISOString().slice(0,10)}"></label>
  <button type="button" class="btn alt" title="ลบ">✕</button>`;
  d.querySelector("button").onclick = () => d.remove();
  return d;
}

function create() {
  app.innerHTML = `<h1>สร้างฟาร์ม (โรงเรือน)</h1>
  <form id="f" class="card"><div class="form2">
    <label>ชื่อโรงเรือน<input name="name" required placeholder="โรงเรือนเมล่อน A"></label>
    <label>ชนิดพืช<input name="crop" required placeholder="เมล่อน"></label>
    <label>ขนาดพื้นที่ (ตารางเมตร)<input name="area" type="number" step="0.01" min="0.01" required></label>
    <label>สถานะ<select name="status"><option value="active">กำลังใช้งาน</option><option value="maintenance">ปิดปรับปรุง</option></select></label>
  </div>
  <h2>อุปกรณ์ที่ต่อกับ ESP32</h2><div id="devs"></div>
  <button type="button" id="add" class="btn alt">+ เพิ่มอุปกรณ์</button>
  <p id="err" class="msg"></p>
  <div class="row"><a class="btn alt" href="#/">ยกเลิก</a><button class="btn">บันทึกฟาร์ม</button></div></form>`;
  const box = document.getElementById("devs"); box.append(devRow());
  document.getElementById("add").onclick = () => box.append(devRow());
  document.getElementById("f").onsubmit = async e => {
    e.preventDefault(); const f = e.target;
    const { data: g, error } = await sb.from("greenhouses").insert({
      name: f.name.value.trim(), crop_type: f.crop.value.trim(), area_sqm: f.area.value, status: f.status.value
    }).select().single();
    if (error) return document.getElementById("err").textContent = error.message;
    const devs = [...box.children].map(r => ({ greenhouse_id: g.greenhouse_id,
      device_name: r.querySelector("[name=dn]").value.trim(), device_type: r.querySelector("[name=dt]").value,
      gpio_pin: r.querySelector("[name=gp]").value.trim(), installed_date: r.querySelector("[name=di]").value }));
    if (devs.length) {
      const { error: e2 } = await sb.from("devices").insert(devs);
      if (e2) return document.getElementById("err").textContent = "บันทึกโรงเรือนแล้ว แต่เพิ่มอุปกรณ์ไม่สำเร็จ: " + e2.message;
    }
    location.hash = "#/farm/" + g.greenhouse_id;
  };
}

async function farm(id) {
  app.innerHTML = "<p class='mute'>กำลังโหลด...</p>";
  const { data: g } = await sb.from("greenhouses").select("*").eq("greenhouse_id", id).maybeSingle();
  if (!g) return app.innerHTML = `<p class="msg">ไม่พบฟาร์มนี้</p><a class="btn alt" href="#/">กลับหน้าหลัก</a>`;
  const { data: all = [] } = await sb.from("greenhouses").select("greenhouse_id,name").order("greenhouse_id");
  const { data: devs = [] } = await sb.from("devices").select("*").eq("greenhouse_id", id).order("device_id");
  const sIds = devs.filter(d => d.device_type === "sensor").map(d => d.device_id);
  const aIds = devs.filter(d => d.device_type === "actuator").map(d => d.device_id);
  const name = Object.fromEntries(devs.map(d => [d.device_id, d.device_name]));
  const sl = sIds.length ? (await sb.from("sensor_logs").select("*").in("device_id", sIds).order("recorded_at", { ascending: false }).limit(20)).data : [];
  const al = aIds.length ? (await sb.from("actuator_logs").select("*").in("device_id", aIds).order("changed_at", { ascending: false }).limit(20)).data : [];
  const last = sl[0];
  const v = x => x ?? "-";
  app.innerHTML = `<div class="row"><h1>${esc(g.name)}</h1>
  <select id="pick" class="pick" aria-label="เลือกฟาร์ม">${all.map(x => `<option value="${x.greenhouse_id}" ${x.greenhouse_id == id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></div>
  <div class="card"><span class="tag">${STATUS[g.status]}</span> พืช: ${esc(g.crop_type)} · พื้นที่ ${g.area_sqm} ตร.ม. · ${devs.length} อุปกรณ์</div>
  <h2>ค่าล่าสุดจากเซนเซอร์</h2>
  <div class="stats">${last ? `
   <div class="card stat"><b>${v(last.temperature)}</b>อุณหภูมิ °C</div>
   <div class="card stat"><b>${v(last.humidity)}</b>ความชื้น %</div>
   <div class="card stat"><b>${v(last.light_level)}</b>แสง (0–4095)</div>
   <div class="card stat"><b>${v(last.vr_value)}</b>VR (0–4095)</div>` : `<div class="card mute">ยังไม่มีข้อมูลจากเซนเซอร์</div>`}</div>
  <div class="row" style="margin-top:12px"><span class="mute">จำลองข้อมูลจาก ESP32 เพื่อทดสอบ</span>
   <span><button class="btn" id="ts" ${sIds.length ? "" : "disabled"}>+ ค่าเซนเซอร์สุ่ม</button>
   <button class="btn" id="ta" ${aIds.length ? "" : "disabled"}>+ สั่งอุปกรณ์สุ่ม</button></span></div>
  <h2>อุปกรณ์</h2><div class="card tbl"><table><tr><th>ชื่อ</th><th>ประเภท</th><th>GPIO</th><th>วันที่ติดตั้ง</th><th></th></tr>
  ${devs.map(d => `<tr><td>${esc(d.device_name)}</td><td>${d.device_type}</td><td>${esc(d.gpio_pin)}</td><td>${d.installed_date}</td><td><button class="btn danger" data-del="${d.device_id}" data-name="${esc(d.device_name)}">ลบ</button></td></tr>`).join("") || "<tr><td colspan=5 class='mute'>ไม่มีอุปกรณ์</td></tr>"}</table></div>
  <h2>ประวัติค่าเซนเซอร์ (20 รายการล่าสุด)</h2><div class="card tbl"><table><tr><th>เวลา</th><th>อุปกรณ์</th><th>°C</th><th>%RH</th><th>แสง</th><th>VR</th></tr>
  ${sl.map(r => `<tr><td>${fmt(r.recorded_at)}</td><td>${esc(name[r.device_id])}</td><td>${v(r.temperature)}</td><td>${v(r.humidity)}</td><td>${v(r.light_level)}</td><td>${v(r.vr_value)}</td></tr>`).join("") || "<tr><td colspan=6 class='mute'>ยังไม่มีข้อมูล</td></tr>"}</table></div>
  <h2>ประวัติการทำงานของอุปกรณ์ควบคุม</h2><div class="card tbl"><table><tr><th>เวลา</th><th>อุปกรณ์</th><th>สถานะ</th><th>PWM</th><th>โหมด</th></tr>
  ${al.map(r => `<tr><td>${fmt(r.changed_at)}</td><td>${esc(name[r.device_id])}</td><td>${r.is_on ? "ON" : "OFF"}</td><td>${v(r.pwm_level)}</td><td>${r.control_mode}</td></tr>`).join("") || "<tr><td colspan=5 class='mute'>ยังไม่มีข้อมูล</td></tr>"}</table></div>
  <h2>จัดการ</h2><button class="btn danger" id="del">ลบโรงเรือนนี้</button><p id="err" class="msg"></p>`;
  document.getElementById("pick").onchange = e => location.hash = "#/farm/" + e.target.value;
  const reload = () => farm(id);
  document.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
    if (!confirm(`ลบอุปกรณ์ ${b.dataset.name}? ประวัติข้อมูลของอุปกรณ์นี้จะถูกลบไปด้วย`)) return;
    const { error } = await sb.from("devices").delete().eq("device_id", b.dataset.del);
    if (error) document.getElementById("err").textContent = error.message; else reload();
  });
  document.getElementById("ts").onclick = async () => {
    await sb.from("sensor_logs").insert(sIds.map(d => ({ device_id: d, temperature: rnd(24, 38), humidity: rnd(40, 90),
      light_level: Math.floor(rnd(0, 4095, 0)), vr_value: Math.floor(rnd(0, 4095, 0)) }))); reload(); };
  document.getElementById("ta").onclick = async () => {
    await sb.from("actuator_logs").insert(aIds.map(d => { const on = Math.random() > .4 ? 1 : 0;
      return { device_id: d, is_on: on, pwm_level: on ? Math.floor(rnd(1, 255, 0)) : 0, control_mode: Math.random() > .5 ? "AUTO" : "MANUAL" }; })); reload(); };
  document.getElementById("del").onclick = async () => {
    if (!confirm("ลบโรงเรือนนี้?")) return;
    const { error } = await sb.from("greenhouses").delete().eq("greenhouse_id", id);
    if (error) document.getElementById("err").textContent = "ลบไม่ได้ (ON DELETE RESTRICT: ต้องลบอุปกรณ์ในโรงเรือนก่อน) — " + error.message;
    else location.hash = "#/";
  };
}

async function dataTab() {
  const { data } = await sb.from("greenhouses").select("greenhouse_id").order("greenhouse_id").limit(1);
  if (data && data.length) return farm(data[0].greenhouse_id);
  app.innerHTML = `<div class="card empty"><h1>ยังไม่มีข้อมูลให้แสดง</h1><p class="mute">ยังไม่มีการสร้างฟาร์ม</p><a class="btn" href="#/create">+ สร้างฟาร์ม</a></div>`;
}

function route() {
  const h = location.hash || "#/";
  const page = h === "#/create" ? "create" : (h === "#/data" || h.startsWith("#/farm/")) ? "data" : "home";
  document.getElementById("cover").hidden = page !== "home";
  document.querySelectorAll("#nav a").forEach(a => a.classList.toggle("on", a.dataset.p === page));
  if (page === "create") create();
  else if (h === "#/data") dataTab();
  else if (page === "data") farm(h.split("/")[2]);
  else home();
}
addEventListener("hashchange", route); route();