// Guided tours for the in-app walkthrough (Ant Design Tour).
//
// A step targets an element by its data-tour attribute, so pages only need the
// marker and all the copy lives here. Add a tour by adding an entry to TOURS and
// starting it with useTour().startTour('id').
//
// Keep steps short and concrete. A step with target: null is shown in the middle
// of the screen, which is what the welcome step uses. A step whose selector is
// not on screen (the desktop tabs on a phone) is dropped when the tour starts.

export const TOURS = {
  dashboard: {
    id: 'dashboard',
    steps: [
      {
        title: 'Welcome to TMR',
        description:
          'This is your Overview. Here is a quick tour of what each card does. You can close it at any time.',
        target: null,
        placement: 'center',
      },
      {
        title: 'Tabs',
        description:
          'These tabs take you anywhere in the system: Dashboard, Bills, Create Bill, Inventory, Quotations and the admin area. On a phone they sit behind the menu button.',
        target: '[data-tour="navbar-tabs"]',
        placement: 'bottom',
      },
      {
        title: 'Top right controls',
        description:
          'The keyboard icon opens the shortcut cheat sheet, the moon button switches between light and dark, and the avatar holds your profile and logout. The cheat sheet is desktop only.',
        target: '[data-tour="navbar-actions"]',
        placement: 'bottom',
      },
      {
        title: 'Bills',
        description:
          'Every sale starts here. Create Bill opens a new bill. View Bills opens the list to search, print or edit one.',
        target: '[data-tour="dashboard-bills"]',
        placement: 'bottom',
      },
      {
        title: 'Quotations',
        description:
          'Prepare a quotation for a customer. When they accept, you can turn it into a bill.',
        target: '[data-tour="dashboard-quotations"]',
        placement: 'bottom',
      },
      {
        title: 'Inventory',
        description:
          'Your bike stock. Add a bike when it arrives, or open the list to see what is available and what is sold.',
        target: '[data-tour="dashboard-inventory"]',
        placement: 'bottom',
      },
      {
        title: 'Reports',
        description:
          'Inventory and sales reports. The Sales Report downloads the same rows as a PDF or a CSV for Excel.',
        target: '[data-tour="dashboard-reports"]',
        placement: 'bottom',
      },
      {
        title: 'Warranty Claims',
        description:
          'Record a claim and print the form for the manufacturer.',
        target: '[data-tour="dashboard-warranty"]',
        placement: 'bottom',
      },
      {
        title: 'Settings',
        description:
          'Your profile and system settings. Admins also manage finance companies and bike models from here.',
        target: '[data-tour="dashboard-settings"]',
        placement: 'bottom',
      },
      {
        title: 'Run it again',
        description:
          'Click Show guide whenever you want this tour again. It will not open on its own after this.',
        target: '[data-tour="dashboard-guide"]',
        placement: 'bottom',
      },
    ],
  },
};
