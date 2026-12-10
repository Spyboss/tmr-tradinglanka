export const TOURS = {
  dashboard: {
    steps: [
      {
        title: 'Your business at a glance',
        description: 'A quick look at sales, revenue and stock that may need attention. You can close this tour whenever you like.',
        target: null,
        placement: 'center',
      },
      {
        title: 'Start with a task',
        description: 'Create a sale or add a bike to stock from these shortcuts.',
        target: '[data-tour="dashboard-quick-actions"]',
        placement: 'bottom',
      },
      {
        title: 'Check the month',
        description: 'Three numbers for the month: where it is heading, bikes standing for 90 days or more, and the value tied up in that aged stock.',
        target: '[data-tour="dashboard-metrics"]',
        placement: 'bottom',
      },
      {
        title: 'Follow revenue',
        description: 'See how sales revenue has changed over the last six months, then open the full report if you need more detail.',
        target: '[data-tour="dashboard-revenue"]',
        placement: 'bottom',
      },
      {
        title: 'Spot ageing stock',
        description: 'Bikes held for 90 days or more appear here, with a link to inventory analytics.',
        target: '[data-tour="dashboard-stock-alerts"]',
        placement: 'top',
      },
    ],
  },
  tools: {
    steps: [
      {
        title: 'Your everyday tools',
        description: 'Shortcuts are grouped by the work they help with. Pick a group to get started.',
        target: null,
        placement: 'center',
      },
      {
        title: 'Sales documents',
        description: 'Open existing bills or quotations, or start a new one.',
        target: '[data-tour="tools-bills"]',
        placement: 'bottom',
      },
      {
        title: 'Stock and reports',
        description: 'Manage bike inventory and check sales or stock performance.',
        target: '[data-tour="tools-inventory"]',
        placement: 'bottom',
      },
      {
        title: 'Claims and settings',
        description: 'Warranty claims and account settings are grouped here.',
        target: '[data-tour="tools-warranty-claims"]',
        placement: 'top',
      },
    ],
  },
};
