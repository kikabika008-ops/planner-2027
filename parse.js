'use strict';
// Turns free text (Ukrainian, Russian, English) into tasks, habits and goals. Works offline.
(() => {
  const PRE = '(?<![\\p{L}\\d])';
  const END = '(?![\\p{L}\\d])';
  const re = (s, f = 'iu') => new RegExp(PRE + '(?:' + s + ')' + END, f);

  const DAILY = re('каждый день|каждое утро|каждый вечер|ежедневно|щодня|кожен день|кожного дня|щоранку|щовечора|every day|every morning|every evening|daily|a day');
  const TODAY = re('сегодня|сьогодні|today|tonight');
  const AFTER = re('послезавтра|післязавтра|the day after tomorrow|day after tomorrow');
  const TOMORROW = re('завтра|tomorrow');
  // Monday first
  const WEEKDAYS = [
    'понедельник|понеділок|пн|monday|mon',
    'вторник|вівторок|вт|tuesday|tue',
    'среда|среду|середа|середу|ср|wednesday|wed',
    'четверг|четвер|чт|thursday|thu',
    'пятница|пятницу|п[\'’ʼ]ятниця|п[\'’ʼ]ятницю|пт|friday|fri',
    'суббота|субботу|субота|суботу|сб|saturday|sat',
    'воскресенье|неділя|неділю|вс|нд|sunday|sun'
  ].map((w) => re(`(?:(?:в|во|у|на|к|до|on|by)\\s+)?(?:${w})`));
  const MONTHS = [
    'январ[яьею]|січ(?:ень|ня|ні)|january|jan',
    'феврал[яьею]|лют(?:ий|ого|ому)|february|feb',
    'март[ае]?|берез(?:ень|ня|ні)|march|mar',
    'апрел[яьею]|квіт(?:ень|ня|ні)|april|apr',
    'ма[йяе]|трав(?:ень|ня|ні)|may',
    'июн[яьею]|черв(?:ень|ня|ні)|june|jun',
    'июл[яьею]|лип(?:ень|ня|ні)|july|jul',
    'август[ае]?|серп(?:ень|ня|ні)|august|aug',
    'сентябр[яьею]|верес(?:ень|ня|ні)|september|sep',
    'октябр[яьею]|жовт(?:ень|ня|ні)|october|oct',
    'ноябр[яьею]|листопада?|листопаді|november|nov',
    'декабр[яьею]|груд(?:ень|ня|ні)|december|dec'
  ];
  const SAVE = re('накопить|скопить|собрать|накопичити|назбирати|зібрати|save|save up');
  const YEARLY = re('(?:(?:в|за|у|на|in|by)\\s+)?(?:2027|этом году|цьому році|this year)(?:\\s+(?:году|год|році|рік))?');

  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const plus = (base, n) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + n);
  // Next time this month (and day) comes round, counting from base
  const upcoming = (base, month, day) => {
    const d = new Date(base.getFullYear(), month, day);
    if (d.getMonth() !== month) return null;
    return d < plus(base, 0) ? new Date(base.getFullYear() + 1, month, day) : d;
  };

  function takeTime(s) {
    const clock = s.match(new RegExp(`${PRE}(?:(?:в|о|об|у|at)\\s+)?([01]?\\d|2[0-3]):([0-5]\\d)${END}`, 'iu'));
    if (clock) return { time: `${pad(clock[1])}:${clock[2]}`, rest: s.replace(clock[0], ' ') };
    // "в 5 вечера", "at 5pm"; a bare "в 15" counts only at the end of the phrase
    const part = s.match(new RegExp(`${PRE}(?:в|о|об|at)\\s+(\\d{1,2})\\s*(утра|дня|вечера|ночи|часов|часа|ранку|вечора|годині|am|pm|$)${END}`, 'iu'));
    if (part && Number(part[1]) < 24) {
      let h = Number(part[1]);
      if (/^(дня|вечера|вечора|pm)$/i.test(part[2]) && h < 12) h += 12;
      if (/^(am|ночи)$/i.test(part[2]) && h === 12) h = 0;
      return { time: `${pad(h)}:00`, rest: s.replace(part[0], ' ') };
    }
    return { time: '', rest: s };
  }

  function takeDates(s, base) {
    for (const [rx, n] of [[AFTER, 2], [TOMORROW, 1], [TODAY, 0]]) {
      if (rx.test(s)) return { dates: [iso(plus(base, n))], rest: s.replace(rx, ' ') };
    }
    for (let m = 0; m < 12; m++) {
      const hit = s.match(re(`(?:(?:до|к|на|by|on)\\s+)?(\\d{1,2})\\s+(?:${MONTHS[m]})`)) || s.match(re(`(?:(?:by|on)\\s+)?(?:${MONTHS[m]})\\s+(\\d{1,2})`));
      const d = hit && upcoming(base, m, Number(hit[1]));
      if (d) return { dates: [iso(d)], rest: s.replace(hit[0], ' ') };
    }
    const num = s.match(new RegExp(`${PRE}(?:(?:до|к|by)\\s+)?(\\d{1,2})\\.(0[1-9]|1[0-2])${END}`, 'iu'));
    const nd = num && upcoming(base, Number(num[2]) - 1, Number(num[1]));
    if (nd) return { dates: [iso(nd)], rest: s.replace(num[0], ' ') };

    const dates = [];
    let rest = s;
    WEEKDAYS.forEach((rx, i) => {
      if (!rx.test(rest)) return;
      rest = rest.replace(rx, ' ');
      dates.push(iso(plus(base, (i - ((base.getDay() + 6) % 7) + 7) % 7)));
    });
    return { dates: dates.sort(), rest };
  }

  function takeMonth(s, base) {
    for (let m = 0; m < 12; m++) {
      const rx = re(`(?:в|до|к|у|in|by)\\s+(?:${MONTHS[m]})`);
      if (!rx.test(s)) continue;
      const year = m < base.getMonth() ? base.getFullYear() + 1 : base.getFullYear();
      return { due: iso(new Date(year, m + 1, 0)), rest: s.replace(rx, ' ') };
    }
    return YEARLY.test(s) ? { due: '', rest: s.replace(YEARLY, ' ') } : null;
  }

  function money(s) {
    const hit = s.match(/(\d[\d\s]*(?:[.,]\d+)?)\s*(к|k|тыс|тис)?(?![\p{L}\d])/iu);
    if (!hit) return null;
    const n = Number(hit[1].replace(/\s/g, '').replace(',', '.')) * (hit[2] ? 1000 : 1);
    return n > 0 ? n : null;
  }

  const tidy = (s) => {
    const x = s.replace(/\s+/g, ' ').replace(/\s+(?:и|і|й|та|and|в|во|у|к|до|on|at|by)$/iu, '').replace(/^[\s\-–—•*.]+|[\s\-–—.]+$/g, '').trim();
    return x.charAt(0).toUpperCase() + x.slice(1);
  };

  window.parsePlan = (text, base) => {
    const out = [];
    for (const raw of text.split(/[\n;]+|,(?!\d)|[.!](?=\s|$)/)) {
      const src = raw.trim();
      if (!src) continue;
      if (DAILY.test(src)) {
        out.push({ kind: 'habit', t: tidy(src.replace(DAILY, ' ')) || tidy(src) });
        continue;
      }
      const day = takeDates(src, base);
      const month = day.dates.length ? null : takeMonth(src, base);
      if (month || (SAVE.test(src) && money(src))) {
        const title = tidy(month ? month.rest : src) || tidy(src);
        out.push({ kind: 'goal', t: title, due: month ? month.due : '', target: SAVE.test(src) ? money(title) : null });
        continue;
      }
      const { time, rest } = takeTime(day.rest);
      const title = tidy(rest) || tidy(src);
      for (const date of day.dates.length ? day.dates : [iso(base)]) out.push({ kind: 'task', t: title, date, time });
    }
    return out;
  };
  window.parseTime = (s) => {
    const { time, rest } = takeTime(s);
    return { time, t: tidy(rest) || s.trim() };
  };
})();
