// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// « Ce live » sur l'accueil : live en cours, spectateurs, followers et abonnés, lus sur Twitch seulement quand l'accueil
// les demande, et une fois par minute au plus. Un nombre que Twitch ne donne pas (compte sans abonnements,
// autorisation manquante…) vaut null.

const EVERY = 60 * 1000;

function createChannelStats({ twitch }) {
  const EMPTY = { online: false, startedAt: null, viewers: null, followers: null, subscribers: null };
  let last = { id: null, at: 0, value: EMPTY };
  let pending = null;

  async function read(id) {
    const ask = (path) => twitch.helix("GET", path).catch(() => null);
    const [streams, followers, subs] = await Promise.all([
      ask("/streams?user_id=" + encodeURIComponent(id)),
      ask("/channels/followers?first=1&broadcaster_id=" + encodeURIComponent(id)),
      ask("/subscriptions?first=1&broadcaster_id=" + encodeURIComponent(id)),
    ]);
    const live = streams?.data?.[0];
    last = { id, at: Date.now(), value: {
      online: !!live, startedAt: live?.started_at || null, viewers: live ? live.viewer_count ?? null : null,
      followers: followers?.total ?? null, subscribers: subs?.total ?? null,
    } };
    return last.value;
  }

  async function state() {
    const id = twitch.user()?.id;
    if (!id) return EMPTY;
    if (last.id === id && Date.now() - last.at < EVERY) return last.value;
    pending = pending || read(id).finally(() => { pending = null; });
    return pending;
  }

  return { state };
}

module.exports = { createChannelStats };
