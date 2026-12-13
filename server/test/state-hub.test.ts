import test from 'node:test';
import assert from 'node:assert/strict';
import { createStateHub, isLocalNotify } from '../src/service/state-hub.ts';

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function makeClient(id: string) {
  const chunkList: string[] = [];
  let ended = false;
  return {
    id,
    chunkList,
    isEnded: () => ended,
    write: (chunk: string) => { chunkList.push(chunk); },
    end: () => { ended = true; },
    eventCount: () => chunkList.filter(c => c.startsWith('event: state-changed')).length,
  };
}

test('变更广播发给其他客户端，不发给唯一来源客户端', async () => {
  const hub = createStateHub({ debounceMs: 15, heartbeatMs: 1000 });
  const clientA = makeClient('a');
  const clientB = makeClient('b');
  hub.addClient(clientA.id, clientA.write, clientA.end);
  hub.addClient(clientB.id, clientB.write, clientB.end);

  hub.notifyChange('a');
  await sleep(40);

  assert.equal(clientA.eventCount(), 0);
  assert.equal(clientB.eventCount(), 1);
  hub.close();
});

test('防抖窗口内的连续变更合并为一次广播', async () => {
  const hub = createStateHub({ debounceMs: 20, heartbeatMs: 1000 });
  const clientA = makeClient('a');
  const clientB = makeClient('b');
  hub.addClient(clientA.id, clientA.write, clientA.end);
  hub.addClient(clientB.id, clientB.write, clientB.end);

  hub.notifyChange('a');
  hub.notifyChange('a');
  hub.notifyChange('a');
  await sleep(50);

  assert.equal(clientB.eventCount(), 1);
  hub.close();
});

test('同一窗口内两个不同来源的变更，双方都能收到', async () => {
  const hub = createStateHub({ debounceMs: 20, heartbeatMs: 1000 });
  const clientA = makeClient('a');
  const clientB = makeClient('b');
  hub.addClient(clientA.id, clientA.write, clientA.end);
  hub.addClient(clientB.id, clientB.write, clientB.end);

  hub.notifyChange('a');
  hub.notifyChange('b');
  await sleep(50);

  assert.equal(clientA.eventCount(), 1);
  assert.equal(clientB.eventCount(), 1);
  hub.close();
});

test('断开连接后不再推送，最后一个客户端断开时清理心跳', async () => {
  const hub = createStateHub({ debounceMs: 10, heartbeatMs: 20 });
  const clientA = makeClient('a');
  hub.addClient(clientA.id, clientA.write, clientA.end);
  assert.equal(hub.hasTimer(), true);

  hub.removeClient('a');
  assert.equal(hub.hasTimer(), false);
  hub.notifyChange('');
  await sleep(30);
  assert.equal(clientA.eventCount(), 0);
  hub.close();
});

test('心跳向在线客户端发送注释帧', async () => {
  const hub = createStateHub({ debounceMs: 10, heartbeatMs: 15 });
  const clientA = makeClient('a');
  hub.addClient(clientA.id, clientA.write, clientA.end);
  await sleep(40);
  assert.equal(clientA.chunkList.some(c => c.startsWith(': ping')), true);
  hub.close();
});

test('本机通知校验：只放行无反代头的回环直连', () => {
  assert.equal(isLocalNotify('127.0.0.1', undefined), true);
  assert.equal(isLocalNotify('::1', ''), true);
  assert.equal(isLocalNotify('::ffff:127.0.0.1', undefined), true);
  assert.equal(isLocalNotify('127.0.0.1', '203.0.113.5'), false);
  assert.equal(isLocalNotify('192.168.1.20', undefined), false);
});
