import { StrictMode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import App from '../../src/App.tsx';
import { createLocalSolverEngine } from '../../src/solver/index.ts';
import {
  createEmptyWorkspaceState,
  createInMemoryStorageRepository,
  exportBackup,
} from '../../src/store/index.ts';

afterEach(() => {
  cleanup();
});

function renderTestApp() {
  const repository = createInMemoryStorageRepository();
  const solverEngine = createLocalSolverEngine();
  return {
    repository,
    solverEngine,
    ...render(<App repository={repository} solverEngine={solverEngine} />),
  };
}

describe('Schedyul App UI integration', () => {
  it('renders local-only BYOD badge, loads sample catalog, separates academic/non-academic units, and shows prerequisite chips', async () => {
    renderTestApp();

    // Wait for initial repository load to settle
    await waitFor(() => {
      expect(screen.getByText('Zero-Data BYOD (Local Only)')).toBeTruthy();
    });

    const loadSampleBtn = screen.getByRole('button', { name: /Load Sample Catalog/i });
    expect(loadSampleBtn).toBeTruthy();
    fireEvent.click(loadSampleBtn);

    // All 6 synthetic courses appear in CourseSelector
    for (const code of ['CS 101', 'PHYS 10', 'LANG 10', 'PE 12', 'STAT 20', 'HIST 99']) {
      expect(screen.getByText(code)).toBeTruthy();
    }

    // Auto-selected sample courses: CS 101 (3u) + PHYS 10 (4u) + LANG 10 (3u) = 10u Acad; PE 12 (2u) = 2u Non-Acad
    const acadTotal = screen.getByLabelText('Academic units total');
    const nonAcadTotal = screen.getByLabelText('Non-academic units total');
    expect(acadTotal.textContent).toContain('Acad: 10u');
    expect(nonAcadTotal.textContent).toContain('Non-Acad: 2u');

    // Non-blocking prerequisite chip on PHYS 10
    expect(screen.getByText(/Prereq: MATH 10/i)).toBeTruthy();

    // Selecting STAT 20 (3u academic) updates Academic units total to 13u without altering Non-Acad
    const selectStatBtn = screen.getByRole('button', { name: 'Select STAT 20' });
    fireEvent.click(selectStatBtn);
    expect(acadTotal.textContent).toContain('Acad: 13u');
    expect(nonAcadTotal.textContent).toContain('Non-Acad: 2u');
  });

  it('filters PE 12 activities, enforces academicLabsOnly & consent toggles, and renders TimetableGrid badges, TBA tray, and equivalence swapper', async () => {
    renderTestApp();

    fireEvent.click(screen.getByRole('button', { name: /Load Sample Catalog/i }));

    // Add STAT 20 so the TBA tray is exercised alongside CS 101, PHYS 10, LANG 10, PE 12
    fireEvent.click(screen.getByRole('button', { name: 'Select STAT 20' }));

    // Expand PE 12 options drawer and filter activity to PICKLEBALL
    fireEvent.click(
      screen.getByRole('button', { name: 'Configure PE 12 sections and activities' }),
    );
    const pickleballCheckbox = screen.getByLabelText('PICKLEBALL') as HTMLInputElement;
    fireEvent.click(pickleballCheckbox);
    expect(pickleballCheckbox.checked).toBe(true);

    // Expand LANG 10 and pin consent section Z (100302) so Consent Required badge is guaranteed
    fireEvent.click(
      screen.getByRole('button', { name: 'Configure LANG 10 sections and activities' }),
    );
    const langPinSelect = document.getElementById('lock-bundle-LANG 10') as HTMLSelectElement;
    fireEvent.change(langPinSelect, { target: { value: '100302' } });

    // Rule sidebar toggles: set Max Labs / Day = 1 with Academic Labs Only ON
    const maxLabsSelect = document.getElementById('rule-max-labs') as HTMLSelectElement;
    fireEvent.change(maxLabsSelect, { target: { value: '1' } });

    const academicLabsCheckbox = screen.getByLabelText(/Academic Labs Only/i) as HTMLInputElement;
    expect(academicLabsCheckbox.checked).toBe(true);

    // Generate schedules with consent allowed (default)
    fireEvent.click(screen.getByRole('button', { name: /Generate Schedules/i }));

    await waitFor(() => {
      expect(screen.getByText(/Generated Candidates/i)).toBeTruthy();
    });

    const grid = screen.getByRole('region', { name: 'Weekly Timetable Grid' });
    // TimetableGrid shows Consent Required badge, Prerequisite Reminder strip, and TBA tray
    expect(within(grid).getAllByText('Consent Required').length).toBeGreaterThan(0);
    expect(within(grid).getByText(/PHYS 10 prerequisites: MATH 10/i)).toBeTruthy();
    const tbaTray = within(grid).getByLabelText('TBA Schedule Tray');
    expect(tbaTray.textContent).toContain('STAT 20');
    expect(within(grid).getByText('PICKLEBALL')).toBeTruthy();

    // Now allow all PE 12 activities again and verify equivalence-class section swapping
    fireEvent.click(
      screen.getByRole('button', { name: 'Configure PE 12 sections and activities' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Allow all' }));
    // Unpin LANG 10 and enable Exclude Consent Required (COI)
    fireEvent.click(
      screen.getByRole('button', { name: 'Configure LANG 10 sections and activities' }),
    );
    fireEvent.change(document.getElementById('lock-bundle-LANG 10') as HTMLSelectElement, {
      target: { value: '' },
    });
    const excludeConsentCheckbox = screen.getByLabelText(
      /Exclude Consent Required \(COI\)/i,
    ) as HTMLInputElement;
    fireEvent.click(excludeConsentCheckbox);
    expect(excludeConsentCheckbox.checked).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: /Generate Schedules/i }));

    await waitFor(() => {
      expect(within(grid).queryByText('Consent Required')).toBeNull();
    });

    // Equivalence-class swapper swaps PE 12 between AB1 (100401 PICKLEBALL) and AB10 (100402 SWIMMING (MALE))
    const equivSwapSelect = within(grid).getByLabelText(
      'Swap equivalent section for PE 12',
    ) as HTMLSelectElement;
    expect(equivSwapSelect.value).toBe('100401');
    fireEvent.change(equivSwapSelect, { target: { value: '100402' } });
    expect(within(grid).getByText('SWIMMING (MALE)')).toBeTruthy();

    // Toggle Academic Labs Only OFF and pin CS 101 G-1L + PE 12 AB13 (both Tue) -> triggers diagnostics banner
    fireEvent.click(
      screen.getByRole('button', { name: 'Configure CS 101 sections and activities' }),
    );
    fireEvent.change(document.getElementById('lock-bundle-CS 101') as HTMLSelectElement, {
      target: { value: '100101' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Configure PE 12 sections and activities' }),
    );
    fireEvent.change(document.getElementById('lock-bundle-PE 12') as HTMLSelectElement, {
      target: { value: '100403' },
    });
    fireEvent.click(academicLabsCheckbox); // now false
    fireEvent.click(screen.getByRole('button', { name: /Generate Schedules/i }));

    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Rule relaxation diagnostics' })).toBeTruthy();
    });
  });

  it('supports Plan A / B / C saving, Plan A diff comparison, backup restore, and Section Closed panic-swap drawer', async () => {
    renderTestApp();

    fireEvent.click(screen.getByRole('button', { name: /Load Sample Catalog/i }));
    fireEvent.click(screen.getByRole('button', { name: /Generate Schedules/i }));

    await waitFor(() => {
      expect(screen.getByText(/Option #1/i)).toBeTruthy();
    });

    // Save Option #1 as Plan A
    fireEvent.click(screen.getByRole('button', { name: 'Save as Plan A' }));
    expect(screen.getByRole('button', { name: 'Viewing' })).toBeTruthy();

    // Select a different candidate (Option #2) and save as Plan B
    const option2Btn = screen.getByRole('button', { name: /Option #2/i });
    fireEvent.click(option2Btn);
    fireEvent.click(screen.getByRole('button', { name: 'Save as Plan B' }));

    // Plan B diff panel compares against Plan A
    const diffPanel = screen.getByLabelText('Comparison against Plan A');
    expect(diffPanel.textContent).toContain('Diff vs Plan A');
    expect(screen.getByText(/match to A/i)).toBeTruthy();

    // Switch back to Plan A and open "Section Closed!" panic-swap drawer
    fireEvent.click(screen.getByRole('button', { name: 'View Plan A' }));
    fireEvent.click(screen.getByRole('button', { name: /Section Closed!/i }));

    const drawer = screen.getByRole('dialog', { name: 'Section Closed Panic-Swap Drawer' });
    expect(drawer).toBeTruthy();

    // Mark CS 101 section inside Plan A as closed
    const csCheckbox = within(drawer)
      .getByText('CS 101')
      .closest('label')!
      .querySelector('input[type="checkbox"]') as HTMLInputElement;
    fireEvent.click(csCheckbox);

    fireEvent.click(
      within(drawer).getByRole('button', { name: /Find Closest Replacements/i }),
    );

    await waitFor(() => {
      expect(within(drawer).getByText('Replacement #1')).toBeTruthy();
    });

    const applyBtns = within(drawer).getAllByRole('button', {
      name: /Apply Replacement/i,
    });
    fireEvent.click(applyBtns[0]);

    // Drawer closes after applying replacement
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Section Closed Panic-Swap Drawer' }),
      ).toBeNull();
    });

    // Test Batch Importer modal open/close & backup paste validation
    fireEvent.click(screen.getByRole('button', { name: 'Paste Backup' }));
    const backupTextarea = screen.getByLabelText('Paste schedyul backup JSON');
    fireEvent.change(backupTextarea, { target: { value: '{"bad":true}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Restore Backup JSON' }));
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Import Catalog' }));
    expect(screen.getByRole('dialog', { name: 'Import Course Catalog' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close importer' }));
    expect(screen.queryByRole('dialog', { name: 'Import Course Catalog' })).toBeNull();
  });

  it('survives React.StrictMode double-mount without disposing the solver and opens simplified file-drop importer', async () => {
    const repository = createInMemoryStorageRepository();
    render(
      <StrictMode>
        <App repository={repository} />
      </StrictMode>,
    );

    await waitFor(() => {
      expect(screen.getByText('Zero-Data BYOD (Local Only)')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Load Sample Catalog/i }));
    fireEvent.click(screen.getByRole('button', { name: /Generate Schedules/i }));

    await waitFor(() => {
      expect(screen.getByText(/Generated Candidates/i)).toBeTruthy();
    });

    // Restore a backup and verify file-drop BatchImporter opens cleanly without legacy paste/watchlist fields
    const restoredState = createEmptyWorkspaceState();
    const backupJson = JSON.stringify(exportBackup(restoredState));

    fireEvent.click(screen.getByRole('button', { name: 'Paste Backup' }));
    fireEvent.change(screen.getByLabelText('Paste schedyul backup JSON'), {
      target: { value: backupJson },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Restore Backup JSON' }));

    fireEvent.click(screen.getByRole('button', { name: 'Import Catalog' }));
    expect(
      screen.getByRole('button', { name: /Drop JSON file here or click to browse/i }),
    ).toBeTruthy();
    expect(screen.queryByLabelText(/Watchlist Filter/i)).toBeNull();
    expect(screen.queryByLabelText(/Paste Paginated JSON/i)).toBeNull();
  });

  it('supports collapsible sidebars, wide SectionInspectorDrawer, exports toolbar, and ranked Priority Order without removed sections', async () => {
    renderTestApp();

    // Removed sections should not exist in the UI
    expect(screen.queryByRole('button', { name: /Extract Guide/i })).toBeNull();
    expect(screen.queryByText(/Presets & Templates/i)).toBeNull();
    expect(screen.queryByText(/Advanced & Weights/i)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Load Sample Catalog/i }));

    // Collapsible Courses & Rules sidebars
    expect(screen.getByRole('region', { name: 'Course Selector' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Scheduling Rules' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Collapse rules sidebar' }));
    expect(screen.queryByRole('region', { name: 'Scheduling Rules' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Toggle rules sidebar' }));
    expect(screen.getByRole('region', { name: 'Scheduling Rules' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Collapse courses sidebar' }));
    expect(screen.queryByRole('region', { name: 'Course Selector' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Toggle courses sidebar' }));
    expect(screen.getByRole('region', { name: 'Course Selector' })).toBeTruthy();

    // Open SectionInspectorDrawer for linked course CS 101 and verify Parent Lecture grouping
    fireEvent.click(
      screen.getByRole('button', { name: 'Configure CS 101 sections and activities' }),
    );
    const inspector = screen.getByRole('dialog', {
      name: 'Section Inspector for CS 101',
    });
    expect(within(inspector).getByText('PARENT LEC')).toBeTruthy();
    expect(within(inspector).getByText('Lecture G')).toBeTruthy();
    fireEvent.click(within(inspector).getByRole('button', { name: 'Close section inspector' }));

    // Add Priority #1 (CS 101 G-2L) and Priority #2 (PE 12 AB10 SWIMMING MALE), then reorder
    fireEvent.change(screen.getByLabelText('Priority course'), {
      target: { value: 'CS 101' },
    });
    fireEvent.change(screen.getByLabelText('Preferred section bundle'), {
      target: { value: '100102' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add as Priority #1/i }));

    fireEvent.change(screen.getByLabelText('Priority course'), {
      target: { value: 'PE 12' },
    });
    fireEvent.change(screen.getByLabelText('Preferred section bundle'), {
      target: { value: '100402' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add as Priority #2/i }));

    const priorityList = screen.getByLabelText('Ranked priority list');
    expect(within(priorityList).getByText('#1')).toBeTruthy();
    expect(within(priorityList).getByText('#2')).toBeTruthy();

    // Generate schedules and confirm top option shows matched priority ranks and exports toolbar
    fireEvent.click(screen.getByRole('button', { name: /Generate Schedules/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Copy Codes/i })).toBeTruthy();
    });
    expect(screen.getByRole('button', { name: /\.ics/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /PNG/i })).toBeTruthy();
    expect(screen.getAllByText(/Priorities: #1, #2/i).length).toBeGreaterThan(0);
  });

  it('keeps basket courses selected when clicked, scopes My Basket subject chips, and filters LAB/day/time across basket in Browse Basket Sections', async () => {
    renderTestApp();

    await waitFor(() => {
      expect(screen.getByText('Zero-Data BYOD (Local Only)')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Load Sample Catalog/i }));

    // Clicking a basket course body opens its Section Inspector Drawer and does NOT remove it from basket
    const acadTotal = screen.getByLabelText('Academic units total');
    expect(acadTotal.textContent).toContain('Acad: 10u');

    fireEvent.click(screen.getByRole('button', { name: 'Open CS 101 details' }));
    expect(
      screen.getByRole('dialog', { name: 'Section Inspector for CS 101' }),
    ).toBeTruthy();
    expect(acadTotal.textContent).toContain('Acad: 10u'); // Still in basket!
    fireEvent.click(screen.getByRole('button', { name: 'Close section inspector' }));

    // Switch to "My Basket (4)": subject chips should ONLY include basket subjects (CS, LANG, PE, PHYS — not HIST or STAT)
    const courseSidebar = screen.getByRole('region', { name: 'Course Selector' });
    fireEvent.click(within(courseSidebar).getByRole('button', { name: /My Basket \(4\)/i }));
    const subjectBar = within(courseSidebar).getByLabelText('Filter by subject');
    expect(within(subjectBar).getByText('CS (1)')).toBeTruthy();
    expect(within(subjectBar).getByText('PE (1)')).toBeTruthy();
    expect(within(subjectBar).queryByText(/HIST/i)).toBeNull();
    expect(within(subjectBar).queryByText(/STAT/i)).toBeNull();

    // Open "Browse Basket Sections" explorer tab
    fireEvent.click(screen.getByRole('button', { name: /Browse Basket Sections/i }));
    const explorer = screen.getByRole('region', { name: 'Basket Section Explorer' });

    // Basket subjects checkboxes only show subjects in basket
    expect(within(explorer).getByLabelText('Filter subject CS')).toBeTruthy();
    expect(within(explorer).getByLabelText('Filter subject PHYS')).toBeTruthy();
    expect(within(explorer).queryByLabelText('Filter subject HIST')).toBeNull();

    // Filter to LAB Only + TUE + 1:00-4:00 PM -> should isolate PHYS 10 A-1L (Tue 1-4 PM)
    fireEvent.click(within(explorer).getByRole('button', { name: 'LAB Only' }));
    fireEvent.click(within(explorer).getByLabelText('Explorer day TUE'));
    fireEvent.click(within(explorer).getByRole('button', { name: '1:00–4:00 PM' }));

    expect(within(explorer).getByText('PHYS 10 A-1L')).toBeTruthy();
    expect(within(explorer).queryByText('CS 101 G-1L')).toBeNull(); // Tue 7-10 AM, outside 1-4 PM
    expect(within(explorer).queryByText('PE 12 AB1')).toBeNull(); // Mon 7-9 AM

    // Clicking "+ Priority" adds it straight to the Priority Order queue in RuleSidebar
    fireEvent.click(within(explorer).getByRole('button', { name: /\+ Priority/i }));
    const priorityList = screen.getByLabelText('Ranked priority list');
    expect(within(priorityList).getByText('PHYS 10')).toBeTruthy();
    expect(within(priorityList).getByText('#1')).toBeTruthy();

    // Dedicated Remove button actually removes CS 101 from basket
    fireEvent.click(
      within(courseSidebar).getByRole('button', { name: 'Remove CS 101 from basket' }),
    );
    expect(acadTotal.textContent).toContain('Acad: 7u');
  });
});
