import { PlanTask } from './plan-check';

export const draftPlan: PlanTask[] = [
  { TaskID: 1, TaskName: 'Requirements', Duration: 3 },
  { TaskID: 2, TaskName: 'UI design', Duration: 4, Predecessor: '1FS' },
  { TaskID: 3, TaskName: 'API build', Duration: 6, Predecessor: '1FS' },
  { TaskID: 4, TaskName: 'Frontend build', Duration: 5, Predecessor: '2FS,3FS' },
  { TaskID: 5, TaskName: 'Testing', Duration: 4, Predecessor: '4FS' },
  { TaskID: 6, TaskName: 'Launch', Duration: 0, Predecessor: '5FS' },
  { TaskID: 7, TaskName: 'Help pages', Duration: 3, Predecessor: '2FS' },
];
