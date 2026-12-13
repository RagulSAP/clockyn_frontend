'use strict';
/**
 * Marketing broadcasts ("Offers & Updates") of the mock backend: the seed and the helpers shared by the app endpoints
 * (routes/broadcasts.js) and the test controls (`/__test/broadcasts/*`).
 *
 * Model (per tenant, `s.broadcasts`): `items` = the messages (the console side), `rows` = one recipient row per
 * (message, user) with the read state; row ids grow with time, so "newest first" = highest row id first (`before_id` paging).
 */
const T = require('./lib/time');

const HOUR = 3600_000;
const iso = (hoursAgo) => new Date(T.now().getTime() - hoursAgo * HOUR).toISOString();

/** The five seeded messages, oldest first. Unread for everybody: the two newest. */
function seedSpecs() {
  return [
    {
      title: 'Welcome to Clockyn',
      body: 'Thanks for choosing Clockyn. Offers, tips and product news from our team will show up here.',
      sent_at: iso(24 * 20),
      read: true,
    },
    {
      title: 'Refer a friend, get a month free',
      body: 'Share your referral code with another business owner. When they subscribe, you both get a discount on the next renewal.',
      link_url: 'https://offers.clockyn.test/refer',
      sent_at: iso(24 * 12),
      read: true,
    },
    {
      title: 'Holiday support hours',
      body: 'Our support team is available from 10 AM to 6 PM on all days except national holidays. Live Chat replies may be slower on those days.',
      edited: true,
      sent_at: iso(24 * 6),
      read: true,
    },
    {
      title: 'New: payroll templates are here',
      body:
        'You can now save a salary structure once and assign it to many staff members.\n\n' +
        'Open Settings, then Salary Structure, and pick Monthly Fixed, Daily Wages or Hourly Calculation. ' +
        'Incentives, overtime and bonus rules work the same way, and every template can be edited later without touching past payslips.\n\n' +
        'Tell us what else you would like to see through Suggest a Feature in Settings.',
      sent_at: iso(24 * 3),
      read: false,
    },
    {
      title: 'Festive offer: 20% off the Prime plan',
      body: 'Upgrade to Prime before the end of the month and get 20% off your first year. Tap the button below to see the offer.',
      image_key: 'broadcasts/festive-offer.png',
      link_url: 'https://offers.clockyn.test/festive',
      link_label: 'Claim the offer',
      sent_at: iso(30),
      read: false,
    },
  ];
}

function emptyBroadcasts() {
  return { seq: 0, rowSeq: 0, items: [], rows: [] };
}

/**
 * Adds a message and a recipient row for each of `userIds` (read per `spec.read`). Returns the message.
 * `spec`: title, body, image_key?, link_url?, link_label?, edited?, sent_at?, audience_role?, read?
 */
function addBroadcast(s, spec, userIds) {
  const b = s.broadcasts;
  b.seq += 1;
  const item = {
    broadcast_id: spec.broadcast_id || `bc-${String(b.seq).padStart(4, '0')}`,
    title: spec.title,
    body: spec.body,
    image_key: spec.image_key || null,
    link_url: spec.link_url || null,
    link_label: spec.link_label || null,
    audience_role: spec.audience_role || 'everyone',
    edited: !!spec.edited,
    sent_at: spec.sent_at || T.isoNow(),
    deleted: false,
  };
  b.items.push(item);
  for (const userId of userIds) {
    b.rowSeq += 1;
    b.rows.push({ id: b.rowSeq, broadcast_id: item.broadcast_id, user_id: userId, read_at: spec.read ? item.sent_at : null });
  }
  return item;
}

/** Users that receive a message of this audience: admins | admins_managers | everyone (active users only). */
function audienceUserIds(s, audienceRole) {
  const roles = audienceRole === 'admins' ? [1] : audienceRole === 'admins_managers' ? [1, 2] : [1, 2, 3];
  return s.users.filter((u) => u.status === 1 && roles.includes(u.role_id)).map((u) => u.user_id);
}

function seedBroadcasts(s) {
  s.broadcasts = emptyBroadcasts();
  const ids = audienceUserIds(s, 'everyone');
  for (const spec of seedSpecs()) addBroadcast(s, spec, ids);
}

module.exports = { seedBroadcasts, addBroadcast, audienceUserIds, emptyBroadcasts };
