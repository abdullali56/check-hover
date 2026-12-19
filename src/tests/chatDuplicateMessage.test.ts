/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ChatMessage } from '../types/chat';
import { reconcileIncomingChatMessage, applyChatAck } from '../utils/useChatSocket';

function runChatDuplicateMessageTests() {
  console.log('=== [START] CHAT DUPLICATE MESSAGE TESTS ===');

  let passed = 0;
  let failed = 0;

  const assert = (desc: string, condition: boolean) => {
    if (condition) {
      console.log(`  ✓ PASS: ${desc}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${desc}`);
      failed++;
    }
  };

  const base: ChatMessage = {
    id: 'msg-1',
    channel: 'aocc-general',
    userId: 'userA',
    userName: 'Alice',
    userRole: 'SUPERVISOR',
    userStation: 'T3',
    userColor: '#10b981',
    userStatus: 'online',
    text: 'hello',
    timestamp: 1000,
  };

  // Test 1: new message appended once
  const r1 = reconcileIncomingChatMessage([], { ...base });
  assert('Test 1: single message appended', r1.length === 1 && r1[0].id === 'msg-1');

  // Test 2: duplicate id ignored
  const r2 = reconcileIncomingChatMessage([base], { ...base, text: 'hello2' });
  assert('Test 2: duplicate id reconciles in place', r2.length === 1 && r2[0].text === 'hello2');

  // Test 3: pending optimistic replaced by canonical server message
  const pending: ChatMessage = {
    ...base,
    id: 'userA:cmsg-1',
    clientMessageId: 'cmsg-1',
    deliveryStatus: 'pending',
    pending: true,
    text: 'hello',
  };
  const canonical: ChatMessage = {
    ...base,
    id: 'msg-server-1',
    clientMessageId: 'cmsg-1',
    text: 'hello',
    timestamp: 1000,
  };
  const r3 = reconcileIncomingChatMessage([pending], canonical);
  assert('Test 3: pending replaced by canonical', r3.length === 1 && r3[0].id === 'msg-server-1' && r3[0].deliveryStatus === 'sent');

  // Test 4: duplicate delivery of canonical ignored
  const r4 = reconcileIncomingChatMessage(r3, { ...canonical });
  assert('Test 4: duplicate canonical ignored', r4.length === 1);

  // Test 5: different clientMessageId appended
  const other: ChatMessage = { ...base, id: 'msg-2', clientMessageId: 'cmsg-2', text: 'other' };
  const r5 = reconcileIncomingChatMessage(r3, other);
  assert('Test 5: different message appended', r5.length === 2);

  // Test 6: failed ack marks optimistic message failed, no duplicate
  const pendingAck: ChatMessage = {
    ...base,
    id: 'userA:cmsg-3',
    clientMessageId: 'cmsg-3',
    deliveryStatus: 'pending',
    pending: true,
  };
  const failedResult = applyChatAck([pendingAck], { clientMessageId: 'cmsg-3', ok: false, error: 'rejected' }, 'userA');
  assert('Test 6: failed ack marks message failed', failedResult.length === 1 && failedResult[0].deliveryStatus === 'failed' && failedResult[0].failed === true);
  assert('Test 6: failed ack creates no duplicate', failedResult.length === 1);

  // Test 7: successful ack reconciles optimistic message
  const okResult = applyChatAck([pendingAck], { clientMessageId: 'cmsg-3', ok: true, messageId: 'msg-server-3' }, 'userA');
  assert('Test 7: successful ack marks message sent', okResult.length === 1 && okResult[0].id === 'msg-server-3' && okResult[0].deliveryStatus === 'sent');

  // Test 8: duplicate ack delivery does not append
  const duplicateAckResult = applyChatAck(okResult, { clientMessageId: 'cmsg-3', ok: true, messageId: 'msg-server-3' }, 'userA');
  assert('Test 8: duplicate ack does not append', duplicateAckResult.length === 1);

  console.log(`=== [END] CHAT DUPLICATE MESSAGE TESTS: ${passed} PASSED, ${failed} FAILED ===`);
  if (failed > 0) {
    throw new Error(`${failed} chat duplicate message tests failed!`);
  }
}

runChatDuplicateMessageTests();
