'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getLogoutTarget } = require('../src/route/auth');

test('返回 IdP 登出地址', () => {
  const client = {
    endSessionUrl: () => 'https://nas:5001/webman/sso/EndSession?client_id=x',
  };
  const url = getLogoutTarget(client, 'http://app:8787/api/auth/callback');
  assert.equal(url, 'https://nas:5001/webman/sso/EndSession?client_id=x');
});

test('登出回跳地址推导为 origin + /api/auth/logged-out', () => {
  let got = null;
  const client = {
    endSessionUrl: (params) => { got = params; return 'https://x/'; },
  };
  getLogoutTarget(client, 'http://192.168.1.10:8787/api/auth/callback');
  assert.equal(got.post_logout_redirect_uri, 'http://192.168.1.10:8787/api/auth/logged-out');
});

test('IdP 不支持登出端点时异常上抛，由路由层兜底', () => {
  const client = {
    endSessionUrl: () => { throw new Error('no end_session_endpoint'); },
  };
  assert.throws(
    () => getLogoutTarget(client, 'http://app:8787/api/auth/callback'),
    /end_session_endpoint/,
  );
});
