const express = require('express');
const router = express.Router();
const axios = require('axios');
const crypto = require('crypto');
const Integration = require('../models/Integration');

// ── In-memory state map (stateless server alternative: use a DB nonce) ──
const oauthStateMap = new Map();

const CLIENT_ID     = process.env.LINKEDIN_CLIENT_ID;
const CLIENT_SECRET = process.env.LINKEDIN_CLIENT_SECRET;
const REDIRECT_URI  = process.env.LINKEDIN_REDIRECT_URI || 'http://localhost:5000/api/auth/linkedin/callback';
const FRONTEND_URL  = process.env.FRONTEND_URL || 'http://localhost:3000';

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/auth/linkedin  — start OAuth2 flow
// ─────────────────────────────────────────────────────────────────────────────
router.get('/linkedin', (req, res) => {
  if (!CLIENT_ID) {
    return res.redirect(
      `${FRONTEND_URL}/workflows?error=missing_linkedin_credentials`
    );
  }

  const state = crypto.randomBytes(16).toString('hex');
  oauthStateMap.set(state, Date.now());

  // Clean up states older than 10 min
  const cutoff = Date.now() - 10 * 60 * 1000;
  for (const [k, v] of oauthStateMap) {
    if (v < cutoff) oauthStateMap.delete(k);
  }

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    state,
    scope: 'openid profile email w_member_social',
  });

  res.redirect(`https://www.linkedin.com/oauth/v2/authorization?${params}`);
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/auth/linkedin/callback  — OAuth2 callback + token exchange
// ─────────────────────────────────────────────────────────────────────────────
router.get('/linkedin/callback', async (req, res) => {
  const { code, state, error, error_description } = req.query;

  if (error) {
    return res.redirect(
      `${FRONTEND_URL}/workflows?error=${encodeURIComponent(error_description || error)}`
    );
  }

  if (!state || !oauthStateMap.has(state)) {
    return res.redirect(`${FRONTEND_URL}/workflows?error=invalid_state`);
  }
  oauthStateMap.delete(state);

  try {
    // Exchange code for tokens
    const tokenRes = await axios.post(
      'https://www.linkedin.com/oauth/v2/accessToken',
      new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
      }),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
    );

    const { access_token, refresh_token, expires_in, scope } = tokenRes.data;
    const expiresAt = new Date(Date.now() + (expires_in || 5183944) * 1000);

    // Fetch user profile via OpenID Connect userinfo
    const profileRes = await axios.get('https://api.linkedin.com/v2/userinfo', {
      headers: { Authorization: `Bearer ${access_token}` },
    });

    const profile = profileRes.data;
    const providerUserId = profile.sub;
    const displayName    = profile.name || `${profile.given_name || ''} ${profile.family_name || ''}`.trim();
    const email          = profile.email || '';
    const picture        = profile.picture || '';

    // Upsert integration record
    await Integration.findOneAndUpdate(
      { provider: 'linkedin', providerUserId },
      {
        provider: 'linkedin',
        providerUserId,
        displayName,
        email,
        profilePicture: picture,
        accessToken: access_token,
        refreshToken: refresh_token || null,
        expiresAt,
        scope,
        raw: profile,
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    res.redirect(`${FRONTEND_URL}/workflows?success=linkedin&name=${encodeURIComponent(displayName)}`);
  } catch (err) {
    console.error('LinkedIn OAuth callback error:', err?.response?.data || err.message);
    res.redirect(
      `${FRONTEND_URL}/workflows?error=${encodeURIComponent(err.message)}`
    );
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/auth/linkedin/status  — check current connection
// ─────────────────────────────────────────────────────────────────────────────
router.get('/linkedin/status', async (req, res) => {
  try {
    const integration = await Integration.findOne({ provider: 'linkedin' })
      .sort({ updatedAt: -1 })
      .select('-accessToken -refreshToken');
    if (!integration) return res.json({ connected: false });
    const expired = integration.expiresAt && integration.expiresAt < new Date();
    res.json({
      connected: !expired,
      expired,
      displayName: integration.displayName,
      email: integration.email,
      profilePicture: integration.profilePicture,
      connectedAt: integration.updatedAt,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// DELETE /api/auth/linkedin  — disconnect
// ─────────────────────────────────────────────────────────────────────────────
router.delete('/linkedin', async (req, res) => {
  try {
    await Integration.deleteMany({ provider: 'linkedin' });
    res.json({ message: 'LinkedIn disconnected' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
