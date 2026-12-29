# Planwise - Project Planning Dashboard

Planwise is an interactive project planning dashboard built with Angular and Syncfusion Gantt. It helps users manage project schedules, track dependencies, analyze critical paths, and simulate schedule changes.

## Features

- **Task Management:** Add, edit, and delete project tasks.
- **Dependency Scheduling:** Automatically update dependent task schedules.
- **Critical Path Analysis:** Identify critical tasks and calculate task float.
- **Scenario Simulation:** Preview schedule changes without affecting the original project.
- **Baseline Comparison:** Compare current schedules with the original project plan.
- **Local Storage:** Save project changes in the browser.
- **Responsive UI:** User-friendly project planning dashboard.

## Technologies Used

- Angular 22.2
- TypeScript 6.0
- Syncfusion Angular Gantt 36.1.30
- Syncfusion Tailwind 3 Theme
- RxJS 7.8

## Getting Started

### Prerequisites

- Node.js compatible with Angular 22.2
- npm
- Angular CLI

### Installation

1. Clone the repository:

   ```bash
   git clone <repository-url>
   ```

2. Navigate to the project folder:

   ```bash
   cd <repository-folder>
   ```

3. Install dependencies:

   ```bash
   npm install
   ```

4. Start the application:

   ```bash
   ng serve
   ```

5. Open the application in your browser:

   http://localhost:4200

**Note:** If `ng` is not recognized, use `npx ng serve`.

## Build

To create a production build:

```bash
ng build
```

## Sample Scenarios

| Scenario | Expected Completion |
|----------|---------------------|
| Original project schedule | January 27, 2027 |
| API build duration increased from 6 to 8 days | January 29, 2027 |
| UI design delayed by 2 days | January 27, 2027 |

## Project Structure

- `src/app/draft-plan.ts` - Sample project data.
- `src/app/plan-check.ts` - Task and dependency validation.
- `src/app/app.ts` - Scheduling and scenario simulation.
- `src/app/app.html` - Dashboard layout.
- `src/app/app.css` - Dashboard styling.

## Notes

- Supports finish-to-start dependencies and a Monday-Friday workweek.
- Uses Syncfusion Gantt's critical path and baseline features.
- Stores project data locally in the browser.
- Does not require AI integration or a backend server.
- A valid Syncfusion license or trial may be required.

## License

Syncfusion components are subject to Syncfusion licensing terms.