// =====================================================================
// MIRACLESPROOF — Daily Catholic Companion Data & Liturgical Calculator
// Original summaries, Scripture citations, Rosary tracker & Vatican links
// =====================================================================

/**
 * Computes Easter Sunday for any Gregorian year (Meeus/Jones/Butcher algorithm).
 */
export function computeEasterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3=March, 4=April
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

function addDays(date, days) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

function firstSundayOfAdvent(year) {
  // Sunday nearest to Nov 30 (between Nov 27 and Dec 3)
  const dec25 = new Date(year, 11, 25);
  const fourthSunday = addDays(dec25, -(dec25.getDay() === 0 ? 7 : dec25.getDay()));
  return addDays(fourthSunday, -21);
}

/**
 * Determines the Roman Rite liturgical season & vestment color for a given date.
 */
export function getLiturgicalSeason(now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const y = today.getFullYear();
  const easter = computeEasterSunday(y);
  const ashWed = addDays(easter, -46);
  const palmSunday = addDays(easter, -7);
  const pentecost = addDays(easter, 49);
  const adventStart = firstSundayOfAdvent(y);
  const christmas = new Date(y, 11, 25);
  const baptismOfLord = (() => {
    // Sunday after Jan 6 (Epiphany)
    const jan6 = new Date(y, 0, 6);
    const offset = jan6.getDay() === 0 ? 7 : 7 - jan6.getDay();
    return addDays(jan6, offset);
  })();

  if (today >= christmas || today <= baptismOfLord) {
    return {
      season: 'Christmas Season',
      color: 'White / Gold',
      swatch: '#F3E3B5',
      note: 'Celebrating the Incarnation of Christ from Christmas Eve through the Baptism of the Lord.'
    };
  }
  if (today >= adventStart && today < christmas) {
    const isGaudete = today.getDay() === 0 && (christmas - today) / 86400000 <= 14 && (christmas - today) / 86400000 > 7;
    return {
      season: isGaudete ? 'Advent (Gaudete Sunday)' : 'Advent',
      color: isGaudete ? 'Rose' : 'Violet',
      swatch: isGaudete ? '#D98CA3' : '#7E57C2',
      note: 'A season of hopeful waiting and spiritual preparation for the coming of Christ.'
    };
  }
  if (today >= palmSunday && today < easter) {
    const dow = today.getDay();
    const isRed = dow === 0 || dow === 5;
    return {
      season: 'Holy Week',
      color: isRed ? 'Red' : 'Violet / White',
      swatch: isRed ? '#C62828' : '#7E57C2',
      note: 'Walking with Christ through His Passion, the Last Supper, and the Cross.'
    };
  }
  if (today >= ashWed && today < palmSunday) {
    const diff = Math.round((easter - today) / 86400000);
    const isLaetare = today.getDay() === 0 && diff === 21;
    return {
      season: isLaetare ? 'Lent (Laetare Sunday)' : 'Lent',
      color: isLaetare ? 'Rose' : 'Violet',
      swatch: isLaetare ? '#D98CA3' : '#7E57C2',
      note: 'Forty days of prayer, fasting, and almsgiving preparing hearts for Easter.'
    };
  }
  if (today >= easter && today <= pentecost) {
    const isPentecost = today.getTime() === pentecost.getTime();
    return {
      season: isPentecost ? 'Pentecost Sunday' : 'Easter Season',
      color: isPentecost ? 'Red' : 'White / Gold',
      swatch: isPentecost ? '#C62828' : '#F3E3B5',
      note: isPentecost
        ? 'Celebrating the descent of the Holy Spirit upon the Apostles and the Church.'
        : 'Fifty days of joy celebrating the Resurrection of Jesus Christ.'
    };
  }
  return {
    season: 'Ordinary Time',
    color: 'Green',
    swatch: '#2E7D32',
    note: 'Growing in daily discipleship by reflecting on the life, teachings, and miracles of Jesus.'
  };
}

export const ROSARY_MYSTERIES = {
  joyful: {
    id: 'joyful',
    name: 'Joyful Mysteries',
    days: 'Monday & Saturday',
    accent: '#D4AF37',
    items: [
      { title: '1. The Annunciation', scripture: 'Luke 1:26–38', fruit: 'Humility', reflection: 'Mary welcomes God’s plan with trusting obedience at Nazareth.' },
      { title: '2. The Visitation', scripture: 'Luke 1:39–56', fruit: 'Love of Neighbor', reflection: 'Mary hastens to serve her cousin Elizabeth, bringing Christ’s joy.' },
      { title: '3. The Nativity', scripture: 'Luke 2:1–20', fruit: 'Poverty of Spirit', reflection: 'The Eternal Word is born humbly in Bethlehem for all humanity.' },
      { title: '4. The Presentation', scripture: 'Luke 2:22–38', fruit: 'Obedience', reflection: 'Jesus is offered to the Father in the Temple as the Light of the Nations.' },
      { title: '5. Finding Jesus in the Temple', scripture: 'Luke 2:41–52', fruit: 'Joy in Seeking Christ', reflection: 'After three days of searching, Mary and Joseph find Jesus in His Father’s house.' }
    ]
  },
  sorrowful: {
    id: 'sorrowful',
    name: 'Sorrowful Mysteries',
    days: 'Tuesday & Friday',
    accent: '#C65353',
    items: [
      { title: '1. The Agony in the Garden', scripture: 'Matthew 26:36–46', fruit: 'Sorrow for Sin', reflection: 'Christ prays in Gethsemane and surrenders completely to the Father’s will.' },
      { title: '2. The Scourging at the Pillar', scripture: 'John 19:1', fruit: 'Purity & Self-Control', reflection: 'Jesus endures brutal suffering in silence out of love for sinners.' },
      { title: '3. The Crowning with Thorns', scripture: 'Matthew 27:27–31', fruit: 'Moral Courage', reflection: 'Mocked as a king, Christ reveals true kingship through humility.' },
      { title: '4. The Carrying of the Cross', scripture: 'Luke 23:26–32', fruit: 'Patience', reflection: 'Jesus walks the road to Calvary, inviting every disciple to persevere.' },
      { title: '5. The Crucifixion & Death', scripture: 'John 19:17–30', fruit: 'Perseverance & Forgiveness', reflection: 'Christ offers His life on the Cross, forgiving those who persecute Him.' }
    ]
  },
  glorious: {
    id: 'glorious',
    name: 'Glorious Mysteries',
    days: 'Wednesday & Sunday',
    accent: '#7FA8E8',
    items: [
      { title: '1. The Resurrection', scripture: 'Mark 16:1–8', fruit: 'Faith', reflection: 'On the third day Jesus rises victorious over sin and death.' },
      { title: '2. The Ascension', scripture: 'Acts 1:6–11', fruit: 'Hope', reflection: 'Christ returns in glory to the Father and sends His followers on mission.' },
      { title: '3. Descent of the Holy Spirit', scripture: 'Acts 2:1–13', fruit: 'Wisdom & Zeal', reflection: 'The Spirit fills Mary and the Apostles at Pentecost to proclaim the Gospel.' },
      { title: '4. The Assumption of Mary', scripture: 'Revelation 12:1', fruit: 'Grace of a Happy Death', reflection: 'Mary is taken body and soul into heavenly glory, a sign of our hope.' },
      { title: '5. The Coronation of Mary', scripture: 'Revelation 12:1–5', fruit: 'Trust in Mary’s Intercession', reflection: 'Honored as Queen of Heaven and Earth, Mary continually points us to her Son.' }
    ]
  },
  luminous: {
    id: 'luminous',
    name: 'Luminous Mysteries',
    days: 'Thursday',
    accent: '#5FB896',
    items: [
      { title: '1. Baptism in the Jordan', scripture: 'Matthew 3:13–17', fruit: 'Openness to the Spirit', reflection: 'The Father names Jesus His beloved Son as the Spirit descends.' },
      { title: '2. Wedding at Cana', scripture: 'John 2:1–12', fruit: 'Trust in Jesus', reflection: 'At Mary’s request, Jesus works His first sign by turning water into wine.' },
      { title: '3. Proclamation of the Kingdom', scripture: 'Mark 1:14–15', fruit: 'Conversion', reflection: 'Jesus calls everyone to repent, believe the Gospel, and receive mercy.' },
      { title: '4. The Transfiguration', scripture: 'Luke 9:28–36', fruit: 'Desire for Holiness', reflection: 'Christ shines with divine glory on the mountain before Peter, James, and John.' },
      { title: '5. Institution of the Eucharist', scripture: 'Luke 22:14–20', fruit: 'Eucharistic Devotion', reflection: 'At the Last Supper Jesus gives Himself as the Bread of Life.' }
    ]
  }
};

export function getTodaysMysteryKey(date = new Date()) {
  const dow = date.getDay(); // 0=Sun..6=Sat
  if (dow === 1 || dow === 6) return 'joyful';
  if (dow === 2 || dow === 5) return 'sorrowful';
  if (dow === 4) return 'luminous';
  return 'glorious';
}

export const CATHOLIC_GUIDES = [
  {
    id: 'sacraments',
    title: 'The Seven Sacraments',
    tag: 'Initiation, Healing & Service',
    url: 'https://www.vatican.va/archive/ENG0015/_INDEX.HTM',
    items: [
      'Baptism — Rebirth into divine life and entry into the Church.',
      'Confirmation — Strengthened with the gifts of the Holy Spirit.',
      'Eucharist — The Body, Blood, Soul, and Divinity of Jesus Christ.',
      'Reconciliation (Confession) — Receiving God’s mercy and forgiveness.',
      'Anointing of the Sick — Healing grace and strength in serious illness.',
      'Holy Orders — Ordination of deacons, priests, and bishops.',
      'Matrimony — Lifelong covenant of love between husband and wife.'
    ]
  },
  {
    id: 'corporal-mercy',
    title: 'Corporal Works of Mercy',
    tag: 'Matthew 25:31–46',
    url: 'https://www.vatican.va/archive/ENG0015/__P8F.HTM',
    items: [
      'Feed the hungry',
      'Give drink to the thirsty',
      'Clothe the naked',
      'Shelter the homeless',
      'Visit the sick',
      'Visit the imprisoned',
      'Bury the dead'
    ]
  },
  {
    id: 'spiritual-mercy',
    title: 'Spiritual Works of Mercy',
    tag: 'Christian Charity',
    url: 'https://www.vatican.va/archive/ENG0015/__P8F.HTM',
    items: [
      'Counsel the doubtful',
      'Instruct the ignorant',
      'Admonish the sinner with charity',
      'Comfort the sorrowful',
      'Forgive injuries',
      'Bear wrongs patiently',
      'Pray for the living and the dead'
    ]
  },
  {
    id: 'precepts',
    title: 'Five Precepts of the Church',
    tag: 'Core Practice',
    url: 'https://www.vatican.va/archive/ENG0015/__P75.HTM',
    items: [
      '1. Attend Mass on Sundays and holy days of obligation.',
      '2. Confess grave sins at least once a year.',
      '3. Receive Holy Communion at least once a year during Easter season.',
      '4. Observe the appointed days of fasting and abstinence.',
      '5. Help provide for the material needs of the Church according to ability.'
    ]
  },
  {
    id: 'gifts-spirit',
    title: 'Seven Gifts of the Holy Spirit',
    tag: 'Isaiah 11:2–3',
    url: 'https://www.vatican.va/archive/ENG0015/__P65.HTM',
    items: [
      'Wisdom — Seeing life and events with God’s perspective.',
      'Understanding — Grasping the truths of faith more deeply.',
      'Counsel — Discerning right choices in difficult situations.',
      'Fortitude — Courage to stand firm in goodness and faith.',
      'Knowledge — Recognizing God’s hand in creation and history.',
      'Piety — Loving reverence toward God as a child to a Father.',
      'Fear of the Lord — Deep awe and respect for God’s majesty.'
    ]
  },
  {
    id: 'examination',
    title: 'Quick Examination of Conscience',
    tag: 'Preparing for Confession',
    url: 'https://www.vatican.va/archive/ENG0015/__P4A.HTM',
    items: [
      'Have I placed God first in prayer, Sunday Mass, and daily trust?',
      'Have I used God’s name with reverence and avoided despair or presumption?',
      'Have I honored my parents, elders, spouse, and family responsibilities?',
      'Have I guarded life, peace, forgiveness, and refused resentment or gossip?',
      'Have I practiced honesty, fairness, modesty, and generosity toward the poor?',
      'Have I thanked God for blessings and tried to grow closer to Christ this week?'
    ]
  }
];

export const DEVOTION_LINKS = [
  { title: 'Vatican Compendium of Prayers', desc: 'Official traditional Catholic prayers (Latin & English) published by the Holy See.', url: 'https://www.vatican.va/archive/compendium_ccc/documents/archive_2005_compendium-ccc_en.html#APPENDIX' },
  { title: 'Catechism of the Catholic Church', desc: 'Complete official teaching on Creed, Sacraments, Moral Life, and Christian Prayer.', url: 'https://www.vatican.va/archive/ENG0015/_INDEX.HTM' },
  { title: 'Pope’s Official Rosary Guide', desc: 'Rosarium Virginis Mariae — St. John Paul II’s apostolic letter on praying the Holy Rosary.', url: 'https://www.vatican.va/content/john-paul-ii/en/apost_letters/2002/documents/hf_jp-ii_apl_20021016_rosarium-virginis-mariae.html' },
  { title: 'Daily Catholic Bible Readings', desc: 'Jump straight into the 73-book Catholic Bible reader built into MIRACLESPROOF.', url: '#bible' }
];
