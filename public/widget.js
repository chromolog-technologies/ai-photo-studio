/* Embeddable chat bubble. Add to any website:
   <script src="https://YOUR-SERVER/widget.js" data-title="Golden Frame Weddings" data-color="#8b5e3c" defer></script> */
(function () {
  var script = document.currentScript;
  var API = (script && script.src ? new URL(script.src).origin : "") + "/api/chat";
  var title = (script && script.dataset.title) || "Chat with us";
  var color = (script && script.dataset.color) || "#8b5e3c";
  var greeting = (script && script.dataset.greeting) ||
    "Hi! Congratulations on the wedding plans 💍 Ask me about packages, prices or your date.";

  var sid = localStorage.getItem("aps_sid");
  if (!sid) { sid = "w_" + Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem("aps_sid", sid); }

  var css = "\
  .aps-btn{position:fixed;right:20px;bottom:20px;width:60px;height:60px;border-radius:50%;border:0;cursor:pointer;background:" + color + ";color:#fff;font-size:26px;box-shadow:0 6px 20px rgba(0,0,0,.25);z-index:99998}\
  .aps-box{position:fixed;right:20px;bottom:92px;width:360px;max-width:calc(100vw - 32px);height:520px;max-height:calc(100vh - 120px);background:#fff;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.25);display:none;flex-direction:column;overflow:hidden;z-index:99999;font:14px/1.45 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}\
  .aps-box.open{display:flex}\
  .aps-head{background:" + color + ";color:#fff;padding:14px 16px;font-weight:600}\
  .aps-head small{display:block;font-weight:400;opacity:.85}\
  .aps-log{flex:1;overflow-y:auto;padding:14px;background:#faf7f4}\
  .aps-msg{max-width:80%;padding:9px 12px;border-radius:14px;margin:6px 0;white-space:pre-wrap;word-wrap:break-word}\
  .aps-bot{background:#fff;border:1px solid #eee;border-bottom-left-radius:4px}\
  .aps-me{background:" + color + ";color:#fff;margin-left:auto;border-bottom-right-radius:4px}\
  .aps-typing{opacity:.6;font-style:italic}\
  .aps-form{display:flex;border-top:1px solid #eee}\
  .aps-form input{flex:1;border:0;padding:14px;font:inherit;outline:none}\
  .aps-form button{border:0;background:none;color:" + color + ";font-weight:600;padding:0 16px;cursor:pointer}";
  var style = document.createElement("style"); style.textContent = css; document.head.appendChild(style);

  var btn = document.createElement("button"); btn.className = "aps-btn"; btn.setAttribute("aria-label", "Open chat"); btn.textContent = "💬";
  var box = document.createElement("div"); box.className = "aps-box";
  box.innerHTML = '<div class="aps-head"></div><div class="aps-log"></div><form class="aps-form"><input placeholder="Type your message…" maxlength="1000" /><button type="submit">Send</button></form>';
  var head = box.querySelector(".aps-head"); head.textContent = title;
  var sub = document.createElement("small"); sub.textContent = "Usually replies instantly · ";
  var pf = document.createElement("a"); pf.href = API.replace("/api/chat", "/#portfolio"); pf.target = "_blank"; pf.rel = "noopener"; pf.textContent = "See our work"; pf.style.color = "#fff";
  sub.appendChild(pf); head.appendChild(sub);
  document.body.appendChild(btn); document.body.appendChild(box);

  var log = box.querySelector(".aps-log"), form = box.querySelector("form"), input = form.querySelector("input");
  var history = JSON.parse(sessionStorage.getItem("aps_log") || "[]");

  function add(text, who, save) {
    var d = document.createElement("div"); d.className = "aps-msg " + (who === "me" ? "aps-me" : "aps-bot");
    // Album tokens [[album:id]] and https links in bot replies become clickable, without innerHTML.
    var SITE = API.replace("/api/chat", "/");
    text.split(/(\[\[album:[a-z0-9-]+\]\]|https?:\/\/[^\s)]+)/g).forEach(function (part) {
      var m = part.match(/^\[\[album:([a-z0-9-]+)\]\]$/);
      if (who !== "me" && (m || /^https:\/\//.test(part))) {
        var a = document.createElement("a");
        a.href = m ? SITE + "#album-" + m[1] : part.replace(/[.,!?]+$/, "");
        a.textContent = m ? "View album \u2197" : a.href;
        a.target = "_blank"; a.rel = "noopener"; a.style.color = color; a.style.fontWeight = "600"; a.style.marginRight = "6px";
        d.appendChild(a);
      } else if (!m) d.appendChild(document.createTextNode(part));
    });
    log.appendChild(d); log.scrollTop = log.scrollHeight;
    if (save) { history.push([who, text]); sessionStorage.setItem("aps_log", JSON.stringify(history.slice(-50))); }
    return d;
  }
  if (history.length) history.forEach(function (h) { add(h[1], h[0], false); }); else add(greeting, "bot", true);

  btn.onclick = function () { box.classList.toggle("open"); if (box.classList.contains("open")) input.focus(); };

  var busy = false;
  form.onsubmit = function (e) {
    e.preventDefault();
    var text = input.value.trim(); if (!text || busy) return;
    busy = true; input.value = ""; add(text, "me", true);
    var t = add("typing…", "bot", false); t.classList.add("aps-typing");
    fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId: sid, message: text }) })
      .then(function (r) { return r.json().catch(function () { return {}; }); })
      .then(function (d) { t.remove(); add(d.reply || "Sorry, something went wrong. Please try again.", "bot", true); })
      .catch(function () { t.remove(); add("I couldn't connect. Please check your internet and try again.", "bot", false); })
      .finally(function () { busy = false; input.focus(); });
  };
})();
