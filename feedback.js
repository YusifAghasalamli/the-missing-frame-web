// Feedback page: send a message, and list approved messages from the Worker.
// No libraries, no cookies. Names and avatars are made from a hash of each message's text.
(function () {
  "use strict";

  var ENDPOINT = "https://feedback.yusifaghasalamli.workers.dev/feedback";

  // ---- Send feedback ----
  var form = document.getElementById("feedback-form");
  var statusEl = document.getElementById("fb-status");

  if (form) {
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var text = form.elements.text.value.trim();
      var checked = form.querySelector('input[name="rating"]:checked');
      if (!text) { statusEl.textContent = "Write a message first."; return; }
      if (!checked) { statusEl.textContent = "Pick a rating."; return; }

      var button = form.querySelector("button");
      button.disabled = true;
      statusEl.textContent = "Sending...";

      fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rating: parseInt(checked.value, 10),
          text: text,
          website: form.elements.website.value
        })
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (res.ok) {
            form.elements.text.value = "";
            statusEl.textContent = "Thank you. Your message was sent; it appears below once it has been read.";
          } else {
            statusEl.textContent = (data && data.error) ? "Not sent: " + data.error + "." : "Not sent. Try again later.";
          }
        });
      }).catch(function () {
        statusEl.textContent = "Not sent: no connection. Try again later.";
      }).then(function () {
        button.disabled = false;
      });
    });
  }

  // ---- All feedback: random name and pixel avatar from a hash of the text ----
  var COLOURS = ["#c08a3e", "#e0b860", "#8c7a66", "#d9cfb8", "#6b5544"];
  var ADJ = ["Quiet", "Warm", "Small", "Dusty", "Late", "Patient", "Gentle", "Odd",
             "Bright", "Sleepy", "Kind", "Brave", "Soft", "Slow", "Lucky", "Still"];
  var NOUN = ["Lamp", "Owl", "Moth", "Kettle", "Button", "Pebble", "Teacup", "Fox",
              "Sparrow", "Lantern", "Mitten", "Comet", "Acorn", "Candle", "Badger", "Spoon"];

  function hash(str, seed) {
    var h = 2166136261 ^ seed;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function nameFor(text) {
    var h = hash(text, 1);
    return ADJ[h % ADJ.length] + " " + NOUN[(h >>> 4) % NOUN.length] + " " + ((h >>> 8) % 90 + 10);
  }

  // 5x5 mirrored pattern on a NIGHT square, 7x7 canvas shown at 5x.
  function avatarFor(text) {
    var c = document.createElement("canvas");
    c.width = 7; c.height = 7;
    c.className = "avatar";
    c.setAttribute("aria-hidden", "true");
    var g = c.getContext("2d");
    g.fillStyle = "#1e2230";
    g.fillRect(0, 0, 7, 7);
    g.fillStyle = COLOURS[hash(text, 2) % COLOURS.length];
    var bits = hash(text, 3);
    for (var y = 0; y < 5; y++) {
      for (var x = 0; x < 3; x++) {
        if (bits & (1 << (y * 3 + x))) {
          g.fillRect(1 + x, 1 + y, 1, 1);
          g.fillRect(5 - x, 1 + y, 1, 1);
        }
      }
    }
    return c;
  }

  var list = document.getElementById("said-list");
  var saidStatus = document.getElementById("said-status");
  if (list && saidStatus) {
    fetch(ENDPOINT, { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (items) {
        if (!Array.isArray(items) || items.length === 0) {
          saidStatus.textContent = "No messages yet. Be the first.";
          return;
        }
        saidStatus.textContent = items.length === 1 ? "1 message." : items.length + " messages.";
        items.forEach(function (it) {
          if (!it || typeof it.text !== "string") return;
          var li = document.createElement("li");
          li.appendChild(avatarFor(it.text));
          var body = document.createElement("div");
          var who = document.createElement("span");
          who.className = "who";
          var date = typeof it.created_at === "string" ? it.created_at.slice(0, 10) : "";
          who.textContent = nameFor(it.text) + "  " + it.rating + "/5" + (date ? "  " + date : "");
          var p = document.createElement("p");
          p.textContent = it.text;
          body.appendChild(who);
          body.appendChild(p);
          li.appendChild(body);
          list.appendChild(li);
        });
      })
      .catch(function () {
        saidStatus.textContent = "Messages could not be loaded right now.";
      });
  }
})();
