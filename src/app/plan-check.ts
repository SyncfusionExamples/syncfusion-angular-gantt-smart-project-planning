export interface PlanTask {
  TaskID: number;
  TaskName: string;
  Duration: number;
  Predecessor?: string;
}

export interface PredecessorReference {
  id: number;
  raw: string;
}

export function getPredecessors(task: PlanTask): PredecessorReference[] {
  if (!task.Predecessor?.trim()) return [];

  return task.Predecessor.split(',').map((raw) => ({
    id: Number(raw.trim().replace(/FS$/i, '')),
    raw: raw.trim(),
  }));
}

export function findProblems(tasks: PlanTask[]): string[] {
  const problems: string[] = [];
  const ids = new Set<number>();
  const byId = new Map<number, PlanTask>();

  if (tasks.length === 0) problems.push('Add at least one task to the plan');
  if (tasks.length > 100) problems.push('A plan can contain no more than 100 tasks');

  for (const task of tasks) {
    if (!Number.isInteger(task.TaskID) || task.TaskID < 1) {
      problems.push(`${task.TaskName || 'Task'}: ID must be a positive whole number`);
      continue;
    }

    if (ids.has(task.TaskID)) {
      problems.push('Two tasks share the same ID');
    } else {
      ids.add(task.TaskID);
      byId.set(task.TaskID, task);
    }

    if (!task.TaskName?.trim()) {
      problems.push(`Task ${task.TaskID}: name is required`);
    } else if (task.TaskName.length > 120) {
      problems.push(`${task.TaskName.slice(0, 40)}: task name cannot exceed 120 characters`);
    }
    if (!Number.isInteger(task.Duration) || task.Duration < 0 || task.Duration > 3650) {
      problems.push(`${task.TaskName || `Task ${task.TaskID}`}: duration must be a whole number between 0 and 3650 days`);
    }
    if ((task.Predecessor?.length ?? 0) > 500) {
      problems.push(`${task.TaskName}: dependency text cannot exceed 500 characters`);
    }
  }

  for (const task of tasks) {
    if (!task.Predecessor?.trim()) continue;

    for (const reference of task.Predecessor.split(',')) {
      const value = reference.trim();
      const match = /^(\d+)(FS)?$/i.exec(value);
      if (!match) {
        problems.push(`${task.TaskName}: "${value}" is not a valid finish-to-start dependency`);
        continue;
      }

      const predecessorId = Number(match[1]);
      if (!byId.has(predecessorId)) {
        problems.push(`${task.TaskName}: depends on task ${predecessorId}, which does not exist`);
      }
    }
  }

  const checked = new Set<number>();
  const path = new Set<number>();
  const hasLoop = (id: number): boolean => {
    if (path.has(id)) return true;
    if (checked.has(id)) return false;

    path.add(id);
    const task = byId.get(id);
    const loop = !!task && getPredecessors(task).some(({ id: predecessorId }) => hasLoop(predecessorId));
    path.delete(id);
    checked.add(id);
    return loop;
  };

  if ([...byId.keys()].some(hasLoop)) {
    problems.push('Some tasks depend on each other in a loop');
  }

  return [...new Set(problems)];
}
