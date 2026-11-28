// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeAppHolder } from '../../ui';
import { TaskPlannerDatabase } from '../../../db';
import { assertTargetsAreSubsystems } from '../../../db/repositories/changeRequestRepo';
import { createSystem } from '../../../db/repositories/systemRepo';
import { ChangeRequestModal } from '../ChangeRequestModal';
import { buildTargetTreeData } from '../TargetSystemsSelector';
import type { System } from '../../../types/models';

const SUBSYSTEM_ONLY = 'Chỉ được gắn subsystem vào CR';

function systemRow(id: string, type: string, parentId: string | null = null): System {
  const now = '2026-01-01T00:00:00.000Z';
  return { id, name: id, code: id, parentId, type, createdAt: now, updatedAt: now };
}

describe('CR target validation (D-25)', () => {
  let db: TaskPlannerDatabase;

  beforeEach(() => {
    db = new TaskPlannerDatabase(`TestDB_s0b_${Math.random()}`);
  });

  afterEach(async () => {
    await db.delete();
  });

  it('repo rejects a LOGICAL_GROUP id and accepts a subsystem id', async () => {
    const parent = await createSystem({ name: 'Parent', code: 'PAR', parentId: null, type: 'LOGICAL_GROUP' }, db);
    const child = await createSystem({ name: 'Web', code: 'WEB', parentId: null, type: 'SERVICE' }, db);

    await expect(assertTargetsAreSubsystems([{ systemId: parent.id }], db)).rejects.toThrow(
      SUBSYSTEM_ONLY
    );
    await expect(assertTargetsAreSubsystems([{ systemId: child.id }], db)).resolves.toBeUndefined();
  });

  it('marking parent and synthetic groups checkable:false keeps their ids out of targets', () => {
    const parent = systemRow('parent', 'LOGICAL_GROUP');
    const child = systemRow('child', 'SERVICE', 'parent');
    const orphan = systemRow('orphan', 'SERVICE');
    const tree = buildTargetTreeData([parent, child, orphan], [], () => ({ label: 'S', color: '#fff' }));

    const parentNode = tree.find((node) => node.value === 'parent');
    const orphanNode = tree.find((node) => node.value === '__orphaned__');
    expect(parentNode).toMatchObject({ selectable: false, checkable: false });
    expect(orphanNode).toMatchObject({ selectable: false, checkable: false });

    const childNode = parentNode?.children?.find((node) => node.value === 'child');
    const orphanChild = orphanNode?.children?.find((node) => node.value === 'orphan');
    for (const node of [childNode, orphanChild]) {
      expect(node).toBeDefined();
      expect(node?.selectable).toBe(true);
      expect(node?.checkable).not.toBe(false);
    }
  });

  it('keeps the modal open with input and the exact save error when onSave rejects', async () => {
    const child = await createSystem({ name: 'Web', code: 'WEB', parentId: null, type: 'SERVICE' }, db);
    const onSave = vi.fn().mockRejectedValue(new Error(SUBSYSTEM_ONLY));

    render(
      <ThemeAppHolder>
        <ChangeRequestModal
          open
          db={db}
          systems={[]}
          initialTargets={[{ systemId: child.id }]}
          onClose={() => {}}
          onSave={onSave}
        />
      </ThemeAppHolder>
    );

    const nameInput = screen.getByPlaceholderText('vd: Tích hợp xác thực SmartCard và hoàn tiền tự động');
    fireEvent.change(nameInput, { target: { value: 'CR giữ input' } });
    fireEvent.change(screen.getByPlaceholderText('vd: CR-2026-001'), { target: { value: 'CR-S0B' } });

    fireEvent.click(screen.getByRole('button', { name: 'Tạo Change Request' }));

    expect(await screen.findByText(SUBSYSTEM_ONLY)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(nameInput).toHaveValue('CR giữ input');
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});
