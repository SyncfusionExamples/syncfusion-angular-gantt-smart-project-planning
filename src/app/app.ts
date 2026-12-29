import { ChangeDetectorRef, Component, inject, ViewChild } from '@angular/core';
import {
  CriticalPathService,
  EditService,
  GanttComponent,
  GanttModule,
  SelectionService,
  ToolbarService,
} from '@syncfusion/ej2-angular-gantt';
import { draftPlan } from './draft-plan';
import { findProblems, getPredecessors, PlanTask } from './plan-check';

export type WorkspaceView = 'mission' | 'timeline' | 'scenarios' | 'insights';

export interface ScheduledTask extends PlanTask {
  StartDate: Date;
  EndDate: Date;
  BaselineStartDate: Date;
  BaselineEndDate: Date;
  Slack: number;
  IsCritical: boolean;
}

export interface ScheduleAnalysis {
  tasks: ScheduledTask[];
  finishDate: Date;
  workingDays: number;
  criticalTaskIds: number[];
}

interface TaskTiming {
  start: number;
  finish: number;
}

export type ActivityCategory = 'task' | 'scenario' | 'baseline' | 'reset' | 'dependency';

export interface ActivityEntry {
  id: number;
  timestamp: string;
  message: string;
  category?: ActivityCategory;
  taskName?: string;
}

interface SavedProject {
  tasks: PlanTask[];
  history: ActivityEntry[];
}

export interface JourneyStage {
  id: string;
  name: string;
  taskIds: number[];
  duration: number;
  progress: number;
  status: 'completed' | 'active' | 'upcoming';
  isCritical: boolean;
}

@Component({
  selector: 'app-root',
  templateUrl: './app.html',
  imports: [GanttModule],
  providers: [CriticalPathService, EditService, SelectionService, ToolbarService],
})
export class App {
  @ViewChild('gantt') gantt?: GanttComponent;
  private readonly cdr = inject(ChangeDetectorRef);

  private readonly storageKey = 'ai-gantt-plan.project.v1';
  readonly projectStart = new Date(2027, 0, 4);
  readonly baseline = this.analyzeSchedule(draftPlan, this.projectStart);
  readonly taskFields = {
    id: 'TaskID',
    name: 'TaskName',
    startDate: 'StartDate',
    endDate: 'EndDate',
    duration: 'Duration',
    dependency: 'Predecessor',
    baselineStartDate: 'BaselineStartDate',
    baselineEndDate: 'BaselineEndDate',
  };
  readonly columns = [
    { field: 'TaskID', headerText: 'ID', width: 58, isPrimaryKey: true },
    { field: 'TaskName', headerText: 'Task', width: 185 },
    { field: 'Duration', headerText: 'Days', width: 72 },
    { field: 'Predecessor', headerText: 'Depends on', width: 110 },
  ];
  readonly splitter = { columnIndex: 3 };
  readonly timelineSettings = { timelineViewMode: 'Week', viewStartDate: new Date(2027, 0, 3) };
  readonly labels = { rightLabel: 'TaskName' };
  readonly workWeek = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

  // Navigation & workspace state
  activeView: WorkspaceView = 'mission';
  activityDrawerOpen = false;
  toastMessage: string | null = null;
  private toastTimer?: ReturnType<typeof setTimeout>;

  // Core project state
  planTasks: PlanTask[] = draftPlan.map((task) => ({ ...task }));
  chartTasks: ScheduleAnalysis['tasks'] = [];
  problems: string[] = [];
  analysis: ScheduleAnalysis | null = null;
  simulationAnalysis: ScheduleAnalysis | null = null;
  activity: ActivityEntry[] = [];

  // Scenario Studio state
  selectedScenarioTaskId = 3;
  scenarioProposedDays = 6;
  scenarioName = 'API integration buffer';
  delayReason = 'Third-party endpoint readiness';
  simulationActive = false;

  // Timeline & Inspector state
  showBaseline = true;
  criticalPathHighlighted = true;
  selectedTaskId: number | null = null;
  inspectorName = '';
  inspectorDuration = 0;
  inspectorPredecessor = '';

  storageMessage = 'Changes are saved automatically on this device.';

  constructor() {
    try {
      const savedProject = this.loadProject();
      if (savedProject) {
        this.planTasks = savedProject.tasks;
        this.activity = [];
        this.syncScenarioControls();
        this.storageMessage = 'Restored your saved project from this device.';
      }
    } catch (error) {
      console.error('Unable to restore the saved project.', error);
      this.storageMessage =
        'Saved data could not be restored. Your sample project is loaded instead.';
    }

    this.recalculate(false);
  }

  // ---------- Navigation ----------
  setView(view: WorkspaceView): void {
    const wasTimeline = this.activeView === 'timeline';
    this.activeView = view;
    if (view === 'timeline' && !wasTimeline) {
      setTimeout(() => {
        this.gantt?.refresh();
      }, 0);
    }
  }

  toggleActivityDrawer(): void {
    this.activityDrawerOpen = !this.activityDrawerOpen;
  }

  showToast(message: string): void {
    this.toastMessage = message;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toastMessage = null;
      this.cdr.detectChanges();
    }, 3000);
  }

  // ---------- Computed Schedule Metrics ----------
  get activeAnalysis(): ScheduleAnalysis | null {
    return this.simulationAnalysis ?? this.analysis;
  }

  get launchLabel(): string {
    return this.activeAnalysis ? this.formatDate(this.activeAnalysis.finishDate) : 'Not scheduled';
  }

  get launchMonthDay(): { month: string; day: string; year: string } {
    const date = this.activeAnalysis?.finishDate ?? this.baseline.finishDate;
    return {
      month: new Intl.DateTimeFormat('en-US', { month: 'short' }).format(date).toUpperCase(),
      day: new Intl.DateTimeFormat('en-US', { day: '2-digit' }).format(date),
      year: String(date.getFullYear()),
    };
  }

  get baselineLaunchLabel(): string {
    return this.formatDate(this.baseline.finishDate);
  }

  get scheduleDelta(): number {
    return this.activeAnalysis ? this.activeAnalysis.workingDays - this.baseline.workingDays : 0;
  }

  get criticalTasks(): ScheduledTask[] {
    return this.activeAnalysis?.tasks.filter((t) => t.IsCritical) ?? [];
  }

  get floatTasks(): ScheduledTask[] {
    return this.activeAnalysis?.tasks.filter((t) => !t.IsCritical && t.Slack > 0) ?? [];
  }

  get maxAvailableFloat(): number {
    const floats = this.floatTasks.map((t) => t.Slack);
    return floats.length ? Math.max(...floats) : 0;
  }

  get projectCompletionPercent(): number {
    const tasks = this.activeAnalysis?.tasks ?? [];
    if (!tasks.length) return 0;
    const baselineDays = this.baseline.workingDays || 1;
    const reqDone = tasks.find((t) => t.TaskID === 1)?.Duration ?? 0;
    return Math.min(100, Math.round((reqDone / baselineDays) * 100));
  }

  get projectHealthScore(): number {
    if (this.problems.length) return 35;
    const delta = Math.max(0, this.scheduleDelta);
    const critRatio =
      this.planTasks.length > 0 ? this.criticalTasks.length / this.planTasks.length : 0;
    const score = Math.round(100 - delta * 6 - critRatio * 18);
    return Math.max(20, Math.min(100, score));
  }

  get projectHealthStatus(): 'Optimal' | 'At Risk' | 'Critical' {
    if (this.problems.length || this.scheduleDelta >= 4) return 'Critical';
    if (this.scheduleDelta > 0) return 'At Risk';
    return 'Optimal';
  }

  get journeyStages(): JourneyStage[] {
    const tasks = this.activeAnalysis?.tasks ?? [];
    const byId = new Map(tasks.map((t) => [t.TaskID, t]));

    const stageDefs: Array<{ id: string; name: string; taskIds: number[]; status: JourneyStage['status']; progress: number }> = [
      { id: 'req', name: 'Requirements', taskIds: [1], status: 'completed', progress: 100 },
      { id: 'design', name: 'Design', taskIds: [2, 7], status: 'active', progress: 65 },
      { id: 'dev', name: 'Development', taskIds: [3, 4], status: 'active', progress: 30 },
      { id: 'test', name: 'Testing', taskIds: [5], status: 'upcoming', progress: 0 },
      { id: 'launch', name: 'Launch', taskIds: [6], status: 'upcoming', progress: 0 },
    ];

    return stageDefs.map((def) => {
      const stageTasks = def.taskIds
        .map((id) => byId.get(id))
        .filter((t): t is ScheduledTask => !!t);
      const duration = stageTasks.reduce((sum, t) => sum + t.Duration, 0);
      const isCritical = stageTasks.some((t) => t.IsCritical);
      return {
        id: def.id,
        name: def.name,
        taskIds: def.taskIds,
        duration,
        progress: def.progress,
        status: def.status,
        isCritical,
      };
    });
  }

  selectJourneyStage(stage: JourneyStage): void {
    const firstTaskId = stage.taskIds[0];
    this.setView('timeline');
    if (firstTaskId) {
      setTimeout(() => this.selectTaskById(firstTaskId), 100);
    }
  }

  // ---------- Scenario Studio ----------
  get selectedScenarioTask(): ScheduledTask | undefined {
    return (
      this.analysis?.tasks.find((t) => t.TaskID === this.selectedScenarioTaskId) ??
      this.analysis?.tasks[0]
    );
  }

  get simulatedAffectedTasks(): ScheduledTask[] {
    if (!this.simulationActive || !this.simulationAnalysis || !this.analysis) return [];
    const baseById = new Map(this.analysis.tasks.map((t) => [t.TaskID, t]));
    return this.simulationAnalysis.tasks.filter((sim) => {
      const base = baseById.get(sim.TaskID);
      if (!base) return false;
      return (
        sim.StartDate.getTime() !== base.StartDate.getTime() ||
        sim.EndDate.getTime() !== base.EndDate.getTime() ||
        sim.Duration !== base.Duration
      );
    });
  }

  onScenarioTaskChange(event: Event): void {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement)) return;
    const id = Number(select.value);
    if (!Number.isInteger(id)) return;
    this.selectedScenarioTaskId = id;
    const task = this.planTasks.find((t) => t.TaskID === id);
    if (task) {
      this.scenarioProposedDays = task.Duration;
    }
  }

  stepScenarioDays(delta: number): void {
    const next = Math.max(0, Math.min(60, this.scenarioProposedDays + delta));
    this.scenarioProposedDays = next;
  }

  onScenarioDaysInput(event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    const val = Number(input.value);
    if (!Number.isInteger(val) || val < 0 || val > 60) return;
    this.scenarioProposedDays = val;
  }

  simulateScenario(): void {
    const targetTask = this.planTasks.find((t) => t.TaskID === this.selectedScenarioTaskId);
    if (!targetTask) return;

    const simulatedTasks = this.planTasks.map((task) =>
      task.TaskID === this.selectedScenarioTaskId
        ? { ...task, Duration: this.scenarioProposedDays }
        : { ...task },
    );

    const simulationProblems = findProblems(simulatedTasks);
    this.simulationAnalysis = simulationProblems.length
      ? null
      : this.analyzeSchedule(simulatedTasks, this.projectStart);
    this.simulationActive = true;
    this.updateChartTasks();

    const label = this.scenarioName.trim() || `${targetTask.TaskName} simulation`;
    this.recordActivity(
      `Simulated "${label}": ${targetTask.TaskName} set to ${this.scenarioProposedDays} days`,
      'scenario',
      targetTask.TaskName,
    );
    this.showToast(`Simulation active: ${targetTask.TaskName} (${this.scenarioProposedDays}d)`);
  }

  exitSimulation(): void {
    if (this.simulationActive) {
      this.recordActivity('Restored original schedule from scenario preview', 'scenario');
      this.showToast('Restored original schedule');
    }
    this.simulationActive = false;
    this.simulationAnalysis = null;
    this.syncScenarioControls();
    this.updateChartTasks();
  }

  // ---------- Timeline Toolbar & Task Inspector ----------
  toggleBaseline(): void {
    this.showBaseline = !this.showBaseline;
  }

  onGanttRowSelected(args: unknown): void {
    if (!isRecord(args)) return;
    const data = args['data'];
    if (!isRecord(data)) return;
    const id = data['TaskID'];
    if (typeof id === 'number') {
      this.selectTaskById(id);
    }
  }

  selectTaskById(taskId: number): void {
    const task = this.activeAnalysis?.tasks.find((t) => t.TaskID === taskId);
    if (!task) return;
    const isSameTask = this.selectedTaskId === task.TaskID;
    this.selectedTaskId = task.TaskID;
    this.inspectorName = task.TaskName;
    this.inspectorDuration = task.Duration;
    this.inspectorPredecessor = task.Predecessor ?? '';
    if (!isSameTask && this.gantt && this.activeView === 'timeline') {
      const idx = this.chartTasks.findIndex((t) => t.TaskID === taskId);
      if (idx >= 0) this.gantt.selectRow(idx);
    }
  }

  closeInspector(): void {
    this.selectedTaskId = null;
  }

  get selectedTask(): ScheduledTask | undefined {
    if (this.selectedTaskId === null) return undefined;
    return this.activeAnalysis?.tasks.find((t) => t.TaskID === this.selectedTaskId);
  }

  get selectedTaskPredecessors(): ScheduledTask[] {
    const task = this.selectedTask;
    if (!task || !this.activeAnalysis) return [];
    const ids = new Set(getPredecessors(task).map((p) => p.id));
    return this.activeAnalysis.tasks.filter((t) => ids.has(t.TaskID));
  }

  get selectedTaskSuccessors(): ScheduledTask[] {
    const task = this.selectedTask;
    if (!task || !this.activeAnalysis) return [];
    return this.activeAnalysis.tasks.filter((candidate) =>
      getPredecessors(candidate).some((p) => p.id === task.TaskID),
    );
  }

  saveInspectorChanges(): void {
    if (this.selectedTaskId === null || this.simulationActive) return;
    const name = this.inspectorName.trim();
    const duration = Number(this.inspectorDuration);
    const predecessor = this.inspectorPredecessor.trim();

    if (!name) {
      this.showToast('Task name cannot be empty');
      return;
    }

    const updated = this.planTasks.map((t) => {
      if (t.TaskID !== this.selectedTaskId) return t;
      return {
        TaskID: t.TaskID,
        TaskName: name,
        Duration: Number.isInteger(duration) && duration >= 0 ? duration : t.Duration,
        ...(predecessor ? { Predecessor: predecessor } : {}),
      };
    });

    const validationProblems = findProblems(updated);
    if (validationProblems.length) {
      this.showToast(validationProblems[0]);
      return;
    }

    this.recordTaskChanges(this.planTasks, updated);
    this.planTasks = updated;
    this.recalculate(true);
    this.showToast(`Saved changes to "${name}"`);
  }

  // ---------- Project Reset & Gantt Sync ----------
  resetProject(): void {
    this.planTasks = draftPlan.map((task) => ({ ...task }));
    this.simulationActive = false;
    this.simulationAnalysis = null;
    this.selectedTaskId = null;
    this.recordActivity('Reset project to the original sample plan', 'reset');
    this.syncScenarioControls();
    this.recalculate();
    this.showToast('Project reset to original baseline');
  }

  onGanttDataChanged(args?: { requestType?: string }): void {
    const type = args?.requestType;
    if (type !== 'save' && type !== 'delete' && type !== 'add' && type !== 'taskbarEditing') {
      return;
    }

    if (this.simulationActive) {
      this.updateChartTasks();
      return;
    }

    const dataSource: unknown = this.gantt?.dataSource;
    if (!Array.isArray(dataSource)) {
      this.storageMessage = 'The edited task list could not be read from the Gantt chart.';
      return;
    }

    try {
      const updatedTasks = dataSource.map((item) => this.readPlanTask(item));
      this.recordTaskChanges(this.planTasks, updatedTasks);
      this.planTasks = updatedTasks;
      this.simulationActive = false;
      this.simulationAnalysis = null;
      this.syncScenarioControls();
      this.recalculate();
    } catch (error) {
      console.error('Unable to apply Gantt edits.', error);
      this.storageMessage =
        'A Gantt edit could not be applied. Check the task fields and try again.';
    }
  }

  private recalculate(save = true): void {
    this.problems = findProblems(this.planTasks);
    this.analysis = this.problems.length
      ? null
      : this.analyzeSchedule(this.planTasks, this.projectStart);
    this.updateChartTasks();

    if (save && !this.problems.length) this.saveProject();
  }

  private updateChartTasks(): void {
    const active = this.activeAnalysis;
    this.chartTasks = active
      ? active.tasks.map((task) => {
          const baselineTask = this.baseline.tasks.find(({ TaskID }) => TaskID === task.TaskID);
          return {
            TaskID: task.TaskID,
            TaskName: task.TaskName,
            Duration: task.Duration,
            Predecessor: task.Predecessor,
            StartDate: new Date(task.StartDate),
            EndDate: new Date(task.EndDate),
            BaselineStartDate: new Date(baselineTask?.StartDate ?? task.StartDate),
            BaselineEndDate: new Date(baselineTask?.EndDate ?? task.EndDate),
            Slack: task.Slack,
            IsCritical: task.IsCritical,
          };
        })
      : [];
  }

  recordActivity(message: string, category: ActivityCategory = 'task', taskName?: string): void {
    this.recordActivities([{ message, category, taskName }]);
  }

  private recordActivities(
    items: Array<{ message: string; category: ActivityCategory; taskName?: string }>,
  ): void {
    if (!items.length) return;
    const timestamp = new Date().toISOString();
    const nextId = Math.max(Date.now(), ...this.activity.map(({ id }) => id + 1));
    const additions: ActivityEntry[] = items.map((item, index) => ({
      id: nextId + index,
      timestamp,
      message: item.message,
      category: item.category,
      ...(item.taskName ? { taskName: item.taskName } : {}),
    }));
    this.activity = [...additions.reverse(), ...this.activity].slice(0, 50);
    this.saveProject();
  }

  formatActivityTime(timestamp: string): string {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(timestamp));
  }

  formatShortDate(date: Date): string {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
    }).format(date);
  }

  private recordTaskChanges(previous: PlanTask[], updated: PlanTask[]): void {
    const previousById = new Map(previous.map((task) => [task.TaskID, task]));
    const updatedById = new Map(updated.map((task) => [task.TaskID, task]));
    const items: Array<{ message: string; category: ActivityCategory; taskName?: string }> = [];

    for (const task of previous) {
      const next = updatedById.get(task.TaskID);
      if (!next) {
        items.push({ message: `Deleted task: ${task.TaskName}`, category: 'task', taskName: task.TaskName });
      } else if (task.Predecessor !== next.Predecessor) {
        items.push({
          message: `Updated dependencies for ${next.TaskName}`,
          category: 'dependency',
          taskName: next.TaskName,
        });
      } else if (task.TaskName !== next.TaskName || task.Duration !== next.Duration) {
        items.push({
          message: `Updated ${next.TaskName} (${next.Duration}d)`,
          category: 'task',
          taskName: next.TaskName,
        });
      }
    }
    for (const task of updated) {
      if (!previousById.has(task.TaskID)) {
        items.push({ message: `Added task: ${task.TaskName}`, category: 'task', taskName: task.TaskName });
      }
    }
    this.recordActivities(items);
  }

  private analyzeSchedule(tasks: PlanTask[], projectStart: Date): ScheduleAnalysis {
    const problems = findProblems(tasks);
    if (problems.length) throw new Error(`Cannot schedule an invalid plan: ${problems.join('; ')}`);

    const taskById = new Map(tasks.map((task) => [task.TaskID, task]));
    const successors = new Map<number, number[]>();
    const timing = new Map<number, TaskTiming>();
    const order: number[] = [];

    for (const { TaskID } of tasks) successors.set(TaskID, []);
    for (const task of tasks) {
      for (const { id } of getPredecessors(task)) successors.get(id)?.push(task.TaskID);
    }

    const calculateTiming = (taskId: number): TaskTiming => {
      const cached = timing.get(taskId);
      if (cached) return cached;

      const task = taskById.get(taskId);
      if (!task) throw new Error(`Task ${taskId} is missing from the plan.`);

      const predecessorFinishes = getPredecessors(task).map(({ id }) => calculateTiming(id).finish);
      const start = predecessorFinishes.length ? Math.max(...predecessorFinishes) : 0;
      const result = { start, finish: start + task.Duration };
      timing.set(taskId, result);
      order.push(taskId);
      return result;
    };

    for (const task of tasks) calculateTiming(task.TaskID);

    const workingDays = Math.max(0, ...[...timing.values()].map(({ finish }) => finish));
    const latestStart = new Map<number, number>();
    for (const taskId of order.reverse()) {
      const task = taskById.get(taskId);
      if (!task) throw new Error(`Task ${taskId} is missing from the plan.`);

      const followingTasks = successors.get(taskId) ?? [];
      const latestFinish = followingTasks.length
        ? Math.min(...followingTasks.map((id) => latestStart.get(id) ?? workingDays))
        : workingDays;
      latestStart.set(taskId, latestFinish - task.Duration);
    }

    const scheduledTasks = tasks.map((task): ScheduledTask => {
      const current = timing.get(task.TaskID);
      if (!current) throw new Error(`Schedule was not calculated for task ${task.TaskID}.`);

      const slack = Math.max(0, (latestStart.get(task.TaskID) ?? 0) - current.start);
      const startOffset = task.Duration === 0 ? Math.max(0, current.finish - 1) : current.start;
      const startDate = this.addWorkingDays(projectStart, startOffset);
      const endDate =
        task.Duration === 0
          ? startDate
          : this.addWorkingDays(projectStart, current.start + task.Duration - 1);

      return {
        ...task,
        StartDate: startDate,
        EndDate: endDate,
        BaselineStartDate: new Date(startDate),
        BaselineEndDate: new Date(endDate),
        Slack: slack,
        IsCritical: slack === 0,
      };
    });

    return {
      tasks: scheduledTasks,
      finishDate: this.addWorkingDays(projectStart, Math.max(0, workingDays - 1)),
      workingDays,
      criticalTaskIds: scheduledTasks
        .filter(({ IsCritical }) => IsCritical)
        .map(({ TaskID }) => TaskID),
    };
  }

  private addWorkingDays(start: Date, offset: number): Date {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    let remaining = Math.max(0, offset);

    while (remaining > 0) {
      date.setDate(date.getDate() + 1);
      if (date.getDay() !== 0 && date.getDay() !== 6) remaining -= 1;
    }
    return date;
  }

  private syncScenarioControls(): void {
    const task = this.planTasks.find((t) => t.TaskID === this.selectedScenarioTaskId);
    if (task) {
      this.scenarioProposedDays = task.Duration;
    }
  }

  private saveProject(): void {
    try {
      if (findProblems(this.planTasks).length) return;
      localStorage.setItem(
        this.storageKey,
        JSON.stringify({ tasks: this.planTasks, history: this.activity }),
      );
      this.storageMessage = 'Saved locally just now.';
    } catch (error) {
      console.error('Unable to save the project locally.', error);
      this.storageMessage =
        'Changes could not be saved in this browser. Check storage permissions.';
    }
  }

  private loadProject(): SavedProject | null {
    const saved = localStorage.getItem(this.storageKey);
    if (saved === null) return null;

    const parsed: unknown = JSON.parse(saved);
    const legacyTasks = Array.isArray(parsed) ? parsed : isRecord(parsed) ? parsed['tasks'] : null;
    if (!Array.isArray(legacyTasks) || legacyTasks.length > 100) {
      throw new Error('Saved project data has an invalid task list.');
    }

    const tasks = legacyTasks.map((item): PlanTask => {
      const task = this.readPlanTask(item);
      if (task.TaskName.length > 120 || (task.Predecessor?.length ?? 0) > 500) {
        throw new Error('Saved project contains task text that exceeds the allowed length.');
      }
      return task;
    });

    const problems = findProblems(tasks);
    if (problems.length) {
      throw new Error(`Saved project failed validation: ${problems.join('; ')}`);
    }

    const history =
      isRecord(parsed) && Array.isArray(parsed['history'])
        ? parsed['history'].map((entry) => this.readActivity(entry)).slice(0, 50)
        : [];
    return { tasks, history };
  }

  private readActivity(value: unknown): ActivityEntry {
    if (
      !isRecord(value) ||
      typeof value['id'] !== 'number' ||
      !Number.isInteger(value['id']) ||
      value['id'] < 1 ||
      typeof value['timestamp'] !== 'string' ||
      Number.isNaN(Date.parse(value['timestamp'])) ||
      typeof value['message'] !== 'string' ||
      value['message'].length > 200
    ) {
      throw new Error('Saved project contains an invalid activity entry.');
    }
    return {
      id: value['id'],
      timestamp: value['timestamp'],
      message: value['message'],
      ...(typeof value['category'] === 'string' ? { category: value['category'] as ActivityCategory } : {}),
      ...(typeof value['taskName'] === 'string' ? { taskName: value['taskName'] } : {}),
    };
  }

  private readPlanTask(value: unknown): PlanTask {
    if (
      !isRecord(value) ||
      typeof value['TaskID'] !== 'number' ||
      typeof value['TaskName'] !== 'string' ||
      typeof value['Duration'] !== 'number'
    ) {
      throw new Error('Task fields do not match the project schema.');
    }

    const predecessor = value['Predecessor'];
    if (predecessor !== undefined && typeof predecessor !== 'string') {
      throw new Error('Task dependency must be text.');
    }

    return {
      TaskID: value['TaskID'],
      TaskName: value['TaskName'],
      Duration: value['Duration'],
      ...(predecessor === undefined ? {} : { Predecessor: predecessor }),
    };
  }

  private formatDate(date: Date): string {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(date);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
