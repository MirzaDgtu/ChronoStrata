import { createViewer } from "./viewer.js";
import { estimate } from "./estimate.js";
import { readSTL } from "./stl.js";

const byId = id => document.getElementById(id);
const dialog = id => byId(id).showModal();

for (const panel of document.querySelectorAll("dialog")) {
  const close = document.createElement("button");
  close.className = "icon";
  close.setAttribute("aria-label", "Закрыть");
  close.innerHTML = '<svg aria-hidden="true"><use href="#close"/></svg>';
  close.onclick = () => panel.close();
  panel.append(close);
}
document.querySelectorAll("svg:not([aria-hidden])").forEach(svg => svg.setAttribute("aria-hidden", "true"));
document.querySelectorAll("button.icon").forEach(btn => btn.title = btn.getAttribute("aria-label"));

const themeButton = byId("theme");
const root = document.documentElement;
function updateThemeLabel() {
  themeButton.title = root.dataset.theme === "dark" ? "Включить светлую тему" : "Включить тёмную тему";
  themeButton.setAttribute("aria-label", themeButton.title);
}
updateThemeLabel();
themeButton.onclick = () => {
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  updateThemeLabel();
  try {
    localStorage.setItem("chronostrata.theme", root.dataset.theme);
  } catch { /* Keep the selection for this page when storage is unavailable. */ }
};

function menu(open) {
  byId("toggle-menu").setAttribute("aria-expanded", open);
  byId("nav").classList.toggle("open", open);
}
byId("toggle-menu").onclick = () => menu(!byId("nav").classList.contains("open"));
document.addEventListener("click", e => {
  if (!e.target.closest("#toggle-menu")) menu(false);
  const opener = e.target.closest("[data-open]");
  if (opener) dialog(opener.dataset.open);
});

const canvas = byId("view");
let viewer;
try {
  viewer = createViewer(canvas);
} catch (error) {
  console.error(error);
  byId("graphics-error").hidden = false;
  document.querySelectorAll(".tools button, #expand-view, #confirm, #quote").forEach(b => b.disabled = true);
}
byId("in").onclick = () => viewer.zoom(1.2);
byId("out").onclick = () => viewer.zoom(1/1.2);
byId("spin").onclick = () => viewer.rotate(65, 0);
byId("reset").onclick = () => viewer.reset();

const expand = byId("expand-view");
function expandView(full) {
  document.body.classList.toggle("expanded", full);
  document.querySelectorAll("header, .intro, .panel, .dimensions, footer").forEach(el => el.inert = full);
  expand.querySelector("use").setAttribute("href", full ? "#collapse" : "#expand");
  expand.title = full ? "Свернуть просмотр" : "Развернуть просмотр";
  expand.setAttribute("aria-label", expand.title);
}
expand.onclick = () => expandView(!document.body.classList.contains("expanded"));
document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  menu(false);
  if (document.body.classList.contains("expanded")) {
    expandView(false);
    expand.focus();
  }
});

const palette = [
  ["Белый", "#f6f6f4"], ["Графитовый", "#303238"], ["Серый", "#a2a6ad"],
  ["Оранжевый", "#ff601d"], ["Синий", "#3666d7"], ["Зелёный", "#30916c"], ["Красный", "#df4446"],
];
for (const [name, color] of palette) {
  const radio = document.createElement("input");
  radio.className = "swatch";
  radio.type = "radio";
  radio.name = "color";
  radio.value = name;
  radio.title = name;
  radio.setAttribute("aria-label", name);
  radio.style.setProperty("--color", color);
  radio.style.setProperty("--ring", name === "Белый" ? "#888e99" : color);
  if (name === "Белый") radio.style.setProperty("--mark", "#232326");
  radio.onchange = () => {
    byId("color-name").value = name;
    viewer?.setColor(color);
  };
  byId("swatches").append(radio);
  if (name === "Оранжевый") {
    radio.checked = true;
    radio.onchange();
  }
}

const qty = byId("copies");
function changeQuantity(delta = 0) {
  const n = Math.min(100, Math.max(1, Math.round(Number(qty.value)) + delta));
  qty.value = n;
  byId("less").disabled = n <= 1;
  byId("more").disabled = n >= 100;
}
byId("more").onclick = () => changeQuantity(1);
byId("less").onclick = () => changeQuantity(-1);
qty.onchange = () => changeQuantity();
changeQuantity();

const confirmation = byId("confirm");
const sizeError = byId("size-error");
const fileError = byId("file-error");
const formatter = new Intl.NumberFormat("ru", { maximumFractionDigits: 3 });
function dimensions(points) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  points.forEach((v, i) => {
    min[i % 3] = Math.min(min[i % 3], v);
    max[i % 3] = Math.max(max[i % 3], v);
  });
  const size = max.map((v, i) => v - min[i]);
  if (size.some(v => v < 0.001)) throw new Error("У детали нулевой размер. Проверьте объём и масштаб.");
  return size;
}
let currentSize;
function showPart(filename = "Helical_Gear.stl", points = null) {
  const size = points ? dimensions(points) : [84, 84, 32];
  viewer?.setPart(points);
  currentSize = size;
  byId("filename").textContent = filename;
  byId("filename").title = filename;
  byId("sample").hidden = Boolean(points);
  byId("size").textContent = size.map(n => formatter.format(n)).join(" × ") + " мм";
  confirmation.checked = false;
  confirmation.removeAttribute("aria-invalid");
  const oversized = !estimate(size, 1);
  confirmation.disabled = oversized || !viewer;
  sizeError.hidden = !oversized;
  sizeError.textContent = oversized ? "Модель не помещается на тестовый стол. С учётом зазора допустимо до 98 × 98 × 100 мм." : "";
  byId("quote").disabled = confirmation.disabled;
  fileError.hidden = true;
  byId("upload-model").close();
}
showPart();
byId("restore").onclick = () => showPart();
byId("pick").onclick = () => byId("file").click();
byId("file").onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = "";
  try {
    if (!/\.stl$/i.test(file.name)) throw new Error("Для локального просмотра выберите файл STL.");
    if (file.size > 32 * 1024 * 1024) throw new Error("Файл больше 32 МиБ. Упростите модель.");
    showPart(file.name, readSTL(await file.arrayBuffer()));
  } catch (e) {
    fileError.textContent = e.message;
    fileError.hidden = false;
  }
};

const form = byId("request-form");
const money = new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB" });
confirmation.onchange = () => {
  sizeError.hidden = true;
  confirmation.removeAttribute("aria-invalid");
};
byId("quote").onclick = () => {
  if (!confirmation.checked) {
    confirmation.setAttribute("aria-invalid", "true");
    sizeError.textContent = "Сверьте габариты модели и подтвердите размеры в миллиметрах.";
    sizeError.hidden = false;
    confirmation.focus();
    return;
  }
  changeQuantity();
  const price = estimate(currentSize, qty.valueAsNumber);
  if (!price) {
    sizeError.textContent = "Печать займёт больше 30 дней. Уменьшите количество деталей.";
    sizeError.hidden = false;
    qty.focus();
    return;
  }
  sizeError.hidden = true;
  for (const [key, value] of Object.entries(price)) byId(key).textContent = money.format(value / 100);
  byId("estimate-spec").textContent = [byId("filename").textContent, byId("size").textContent,
    "PLA", byId("color-name").value, qty.value + " шт.", byId("notes").value.trim()].filter(Boolean).join(" · ");
  dialog("estimate");
};
byId("edit").onclick = () => byId("estimate").close();
byId("continue").onclick = () => {
  byId("estimate").close();
  byId("summary").textContent = byId("estimate-spec").textContent + " · " + byId("total").textContent;
  const now = new Date();
  form.elements.date.min = new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  dialog("request");
};
let created = 0;
form.onsubmit = event => {
  event.preventDefault();
  const data = new FormData(form);
  const requests = byId("requests");
  if (!created) requests.replaceChildren();
  const entry = document.createElement("article");
  const heading = document.createElement("b");
  heading.textContent = "Демозаявка № " + (++created) + " · Без отправки";
  entry.append(heading);
  const date = data.get("date") ? new Date(data.get("date") + "T00:00").toLocaleDateString("ru") : "";
  for (const value of [byId("summary").textContent, data.get("purpose"), data.get("city"), date, data.get("email")]) {
    if (!value) continue;
    const line = document.createElement("p");
    line.textContent = value;
    entry.append(line);
  }
  requests.prepend(entry);
  form.reset();
  byId("request").close();
  dialog("history");
};
