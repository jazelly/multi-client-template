import assert from 'node:assert/strict';
import { test } from 'node:test';
import { can, DEFAULT_ROLES } from '../packages/shared/src/access.ts';

test('only owners manage members and viewers cannot write or use AI', () => {
  const roles = Object.fromEntries(DEFAULT_ROLES.map(role => [role.key, role]));
  assert.ok(can(roles.owner, 'members.manage'));
  assert.ok(can(roles.editor, 'notes.write'));
  assert.ok(!can(roles.editor, 'members.manage'));
  assert.ok(!can(roles.viewer, 'notes.write'));
  assert.ok(!can(roles.viewer, 'ai.chat'));
});
