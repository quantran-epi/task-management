import React, { useMemo } from 'react';
import { TreeSelect, Tag, TreeSelectSHOW_CHILD } from '../ui';
import { FolderOutlined, BranchesOutlined } from '../ui/icon';
import { useLiveQuery } from 'dexie-react-hooks';
import { db as defaultDb, type TaskPlannerDatabase } from '../../db';
import type { System } from '../../types/models';
import { isLogicalParent, isSubsystem } from '../../db/repositories/systemRepo';
import { useSystemTypeLookup } from '../../services/system/systemTypeSettings';

export interface TargetSystemsSelectorProps {
  value?: string[];
  onChange?: (value: string[]) => void;
  placeholder?: string;
  style?: React.CSSProperties;
  db?: TaskPlannerDatabase;
  disabled?: boolean;
  /** Subsystem ids pre-selected by the caller (D-34 soft lock) — marked, still removable. */
  preselectedIds?: string[];
  /** Caller already holds the system list; avoids a first-paint window where values render raw. */
  systems?: System[] | undefined;
}

export interface TreeNode {
  title: React.ReactNode;
  value: string;
  key: string;
  selectable?: boolean;
  /** False on synthetic/parent rows: treeCheckable otherwise injects their id into `targets`. */
  checkable?: boolean;
  disabled?: boolean;
  children?: TreeNode[];
}

export type TargetTypeLookup = (value: string) => { label: string; color: string };

/** Pure tree builder so D-25 can be asserted without mounting the component. */
export function buildTargetTreeData(
  allSystems: readonly System[],
  preselectedIds: readonly string[],
  typeLookup: TargetTypeLookup
): TreeNode[] {
  if (allSystems.length === 0) return [];

  // D-24: classification keys on `type` alone. A parent is a LOGICAL_GROUP, never
  // "anything without a parentId" — an unparented SERVICE is still a subsystem.
  const parentNodes: System[] = allSystems.filter(isLogicalParent);
  const subsystemNodes: System[] = allSystems.filter(isSubsystem);

  const preselected = new Set(preselectedIds);

  const renderSubsystem = (child: System, iconColor: string): TreeNode => ({
    key: child.id,
    value: child.id,
    selectable: true,
    title: (
      <span>
        <BranchesOutlined style={{ marginRight: 6, color: iconColor }} />
        <span>{child.name}</span>
        <span style={{ fontFamily: 'monospace', color: '#595959', marginLeft: 6, fontSize: 'var(--font-size-xs)' }}>
          ({child.code})
        </span>
        <Tag
          color={typeLookup(child.type).color}
          style={{ marginLeft: 6, fontSize: 10, padding: '0 4px', lineHeight: '16px' }}
        >
          {typeLookup(child.type).label}
        </Tag>
        {preselected.has(child.id) && (
          <Tag color="blue" style={{ marginLeft: 6, fontSize: 10, padding: '0 4px', lineHeight: '16px' }}>
            Đã chọn sẵn
          </Tag>
        )}
      </span>
    ),
  });

  const result: TreeNode[] = parentNodes.map((parent) => {
    const children = subsystemNodes.filter((c) => c.parentId === parent.id);
    return {
      key: parent.id,
      value: parent.id,
      selectable: false, // Parent system (Logical Group) cannot be directly targeted
      checkable: false,
      disabled: false,
      title: (
        <span>
          <FolderOutlined style={{ marginRight: 6, color: '#722ed1' }} />
          <span style={{ fontWeight: 600 }}>{parent.name}</span>
          <span style={{ color: 'var(--fg-secondary)', marginLeft: 6, fontSize: 'var(--font-size-xs)' }}>[{parent.code}]</span>
        </span>
      ),
      children: children.map((child) => renderSubsystem(child, '#13c2c2')),
    };
  });

  // Subsystems with no parent, or whose parent row is missing, land under a synthetic
  // selectable group rather than becoming group headers themselves.
  const parentIds = new Set(parentNodes.map((p) => p.id));
  const orphaned = subsystemNodes.filter((c) => !c.parentId || !parentIds.has(c.parentId));
  if (orphaned.length > 0) {
    result.push({
      key: '__orphaned__',
      value: '__orphaned__',
      selectable: false,
      checkable: false,
      title: <span style={{ color: 'var(--warning)' }}>Chưa phân nhóm hệ thống</span>,
      children: orphaned.map((child) => renderSubsystem(child, 'var(--warning)')),
    });
  }

  return result;
}

export const TargetSystemsSelector: React.FC<TargetSystemsSelectorProps> = ({
  value = [],
  onChange,
  placeholder = 'Chọn các subsystem chịu ảnh hưởng...',
  style,
  db = defaultDb,
  disabled = false,
  preselectedIds = [],
  systems,
}) => {
  const liveSystems = useLiveQuery(() => db.systems.toArray(), [db]) ?? [];
  const typeLookup = useSystemTypeLookup(db);
  const allSystems = systems ?? liveSystems;

  const treeData = useMemo(
    () => buildTargetTreeData(allSystems, preselectedIds, typeLookup),
    [allSystems, preselectedIds, typeLookup]
  );

  return (
    <div data-testid="target-systems-selector">
      <TreeSelect
        treeData={treeData}
        value={value}
        onChange={onChange ?? (() => {})}
        treeCheckable
        showCheckedStrategy={TreeSelectSHOW_CHILD}
        placeholder={placeholder}
        style={{ width: '100%', ...style }}
        disabled={disabled}
        allowClear
        treeDefaultExpandAll
      />
    </div>
  );
};
