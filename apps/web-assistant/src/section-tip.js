/** Clickable “i” tips for assistant desk (mirrors doctor SectionTip). */

const TIPS = {
  chamber: {
    en: "Pick the chamber desk you are working. Queue and new serials belong to this chamber only.",
    bn: "যে চেম্বারে কাজ করছেন সেটি বেছে নিন। কিউ ও নতুন সিরিয়াল শুধু এই চেম্বারের।",
  },
  refresh: {
    en: "Reload today’s queue for the selected chamber from the server. Use after another desk adds patients, or if the list looks stale.",
    bn: "নির্বাচিত চেম্বারের আজকের কিউ সার্ভার থেকে আবার লোড করে। অন্য ডেস্ক রোগী যোগ করলে বা তালিকা পুরনো মনে হলে চাপুন।",
  },
  deskToday: {
    en: "Present = doctor hides register/search and only opens today’s serials. Absent today = doctor can add patients for this chamber.",
    bn: "উপস্থিত = ডাক্তার রেজিস্টার/সার্চ লুকায়। অনুপস্থিত = ডাক্তার এই চেম্বারে রোগী যোগ করতে পারেন।",
  },
  register: {
    en: "Creates the patient and assigns today’s serial for this chamber. Doctor queue updates within a few seconds.",
    bn: "রোগী তৈরি করে এই চেম্বারে আজকের সিরিয়াল দেয়। ডাক্তারের কিউ কয়েক সেকেন্ডে আপডেট হয়।",
  },
  voice: {
    en: "Mic / Alt+M dictates into the field. Shift+click Mic toggles English ↔ বাংলা speech. Save spelling teaches name fixes on this PC.",
    bn: "Mic / Alt+M দিয়ে ফিল্ডে বলুন। Shift+ক্লিক ইংরেজি ↔ বাংলা বদলায়। Save spelling এই পিসিতে নামের বানান শেখায়।",
  },
  addQueue: {
    en: "Search any patient by name or phone — including people who visited on earlier days. Then set fee/vitals and Assign serial for today’s chamber queue.",
    bn: "নাম বা ফোন দিয়ে যেকোনো রোগী খুঁজুন — আগের দিনের ভিজিটও পাওয়া যায়। তারপর ফি/ভাইটালস দিয়ে আজকের কিউতে Assign serial করুন।",
  },
  queue: {
    en: "Today’s check-ins for this chamber. Current = with the doctor; Done = finished. Refresh after changes from another desk.",
    bn: "এই চেম্বারে আজকের চেক-ইন। Current = ডাক্তারের কাছে; Done = শেষ। অন্য ডেস্ক থেকে পরিবর্তন হলে Refresh করুন।",
  },
  language: {
    en: "Assistant desk labels in English or Bangla. Mic language is separate — Shift+click each Mic for EN/বাংলা speech.",
    bn: "সহকারী ডেস্কের লেবেল ইংরেজি বা বাংলা। Mic ভাষা আলাদা — প্রতি Mic-এ Shift+ক্লিক করে EN/বাংলা বলার ভাষা বদলান।",
  },
};

function tipSvg() {
  return `<svg class="section-tip-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
    <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.75" />
    <circle cx="12" cy="8.25" r="1.15" fill="currentColor" stroke="none" />
    <path d="M12 11.25v5.25" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" />
  </svg>`;
}

let openPop = null;

function closePop() {
  if (openPop) {
    openPop.remove();
    openPop = null;
  }
}

export function mountSectionTips(root = document, getLocale = () => "en") {
  root.querySelectorAll("[data-tip]").forEach((host) => {
    if (host.dataset.tipReady === "1") return;
    const tipId = host.getAttribute("data-tip");
    if (!tipId || !TIPS[tipId]) return;
    host.dataset.tipReady = "1";
    host.classList.add("section-tip-host");

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "section-tip-btn";
    btn.innerHTML = tipSvg();
    btn.setAttribute("aria-label", "Instructions");
    btn.title = "How to use";

    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      closePop();
      const locale = getLocale() === "bn" ? "bn" : "en";
      const text = TIPS[tipId][locale] || TIPS[tipId].en;
      const pop = document.createElement("div");
      pop.className = "section-tip-pop";
      pop.setAttribute("role", "dialog");
      pop.innerHTML = `<p class="section-tip-text"></p>`;
      pop.querySelector(".section-tip-text").textContent = text;
      document.body.appendChild(pop);
      openPop = pop;

      const r = btn.getBoundingClientRect();
      const pad = 8;
      const width = Math.min(320, Math.max(220, window.innerWidth - pad * 2));
      let left = r.left;
      if (left + width > window.innerWidth - pad) {
        left = Math.max(pad, window.innerWidth - pad - width);
      }
      let top = r.bottom + 8;
      requestAnimationFrame(() => {
        const h = pop.offsetHeight || 96;
        if (top + h > window.innerHeight - pad) {
          top = Math.max(pad, r.top - 8 - h);
        }
        pop.style.top = `${top}px`;
        pop.style.left = `${left}px`;
        pop.style.width = `${width}px`;
      });
    });

    host.appendChild(btn);
  });

  if (!document.documentElement.dataset.tipDocBound) {
    document.documentElement.dataset.tipDocBound = "1";
    document.addEventListener("mousedown", (e) => {
      if (openPop && !openPop.contains(e.target) && !e.target.closest?.(".section-tip-btn")) {
        closePop();
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closePop();
    });
  }
}
