// Khmerophon learning guide: progress ticks only. "Chapter done" is kept in this browser's localStorage
// (key below), a per-viewer convenience: nothing leaves the device, and the pages work the same without it.
(function () {
  "use strict";
  var KEY = "khmerophon.learn.done";

  function read() {
    try {
      var v = JSON.parse(window.localStorage.getItem(KEY) || "[]");
      return Array.isArray(v) ? v.filter(function (x) { return typeof x === "string"; }) : [];
    } catch (e) {
      return [];
    }
  }

  function write(list) {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(list));
    } catch (e) {
      /* storage blocked (private window, file:// policy): the tick just isn't remembered */
    }
  }

  function paint() {
    var done = read();
    var links = document.querySelectorAll("[data-ch]");
    for (var i = 0; i < links.length; i++) {
      var on = done.indexOf(links[i].getAttribute("data-ch")) >= 0;
      links[i].classList.toggle("is-done", on);
      var st = links[i].querySelector(".st");
      if (st) st.textContent = on ? "Done" : "";
    }
    var bar = document.getElementById("progress-bar");
    var txt = document.getElementById("progress-text");
    if (bar && txt) {
      var total = Number(bar.getAttribute("data-total")) || 1;
      var n = 0;
      for (var j = 0; j < done.length; j++) if (/^\d\d$/.test(done[j])) n++;
      bar.style.width = Math.min(100, Math.round((100 * n) / total)) + "%";
      txt.textContent = n + " of " + total + " chapters done";
    }
  }

  var box = document.getElementById("done");
  if (box) {
    var ch = box.getAttribute("data-ch");
    box.checked = read().indexOf(ch) >= 0;
    box.addEventListener("change", function () {
      var list = read().filter(function (x) { return x !== ch; });
      if (box.checked) list.push(ch);
      write(list);
      paint();
    });
  }
  paint();
})();
