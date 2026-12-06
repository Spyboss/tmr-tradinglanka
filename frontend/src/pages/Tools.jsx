import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { FileTextOutlined, FileSearchOutlined, ShoppingCartOutlined, BarChartOutlined, SafetyCertificateOutlined, SettingOutlined } from '@ant-design/icons';

// Preserved navigation overview from the former home page.
export default function Tools() {
  const { isAdmin } = useAuth();
  const groups = [
    { title: 'Bills', icon: <FileTextOutlined />, color: 'green', description: 'View and manage all bills', links: [['View Bills', '/bills'], ['Create Bill', '/bills/new']] },
    { title: 'Quotations', icon: <FileSearchOutlined />, color: 'orange', description: 'Manage quotations and invoices', links: [['View Quotations', '/quotations'], ['New Quotation', '/quotations/new']] },
    { title: 'Inventory', icon: <ShoppingCartOutlined />, color: 'purple', description: 'Manage your bike inventory', links: [['View Inventory', '/inventory'], ['Add to Inventory', '/inventory/add']] },
    { title: 'Reports', icon: <BarChartOutlined />, color: 'indigo', description: 'View sales and inventory reports', links: [['Inventory Report', '/inventory/report'], ['Finance Company Sales', '/reports/finance-company-sales'], ['Sales Report', '/reports/sales-report']] },
    { title: 'Warranty Claims', icon: <SafetyCertificateOutlined />, color: 'cyan', description: 'Manage warranty claims', links: [['View Claims', '/warranty-claims'], ['New Claim', '/warranty-claims/new']] },
    { title: 'Settings', icon: <SettingOutlined />, color: 'gray', description: 'Configure system settings', links: [['View Settings', '/settings'], ...(isAdmin() ? [['Finance Companies', '/admin/finance-companies'], ['Bike Models', '/admin/bike-models']] : [])] },
  ];

  const iconTones = { green: 'text-green-600 dark:text-green-400', orange: 'text-orange-600 dark:text-orange-400', purple: 'text-purple-600 dark:text-purple-400', indigo: 'text-indigo-600 dark:text-indigo-400', cyan: 'text-cyan-600 dark:text-cyan-400', gray: 'text-gray-600 dark:text-gray-300' };
  return <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
    <header><p className="text-sm font-semibold uppercase tracking-[0.16em] text-blue-600 dark:text-blue-400">Workspace</p><h1 className="mt-1 text-3xl font-bold text-gray-900 dark:text-gray-100">Tools</h1><p className="mt-2 text-gray-600 dark:text-gray-400">Shortcuts for everyday dealership work.</p></header>
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
      {groups.map(group => <section key={group.title} className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-700 dark:bg-gray-800">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-gray-900 dark:text-gray-100"><span className={iconTones[group.color]}>{group.icon}</span>{group.title}</h2>
        <p className="mb-5 mt-2 text-sm text-gray-600 dark:text-gray-300">{group.description}</p>
        <div className="flex flex-col gap-2">{group.links.map(([label, to], index) => <Link key={to} to={to} className={`rounded-lg px-4 py-2.5 text-center text-sm font-semibold transition-colors ${index === 0 ? 'bg-gray-900 text-white hover:bg-gray-700 dark:bg-gray-100 dark:text-gray-900 dark:hover:bg-white' : 'border border-gray-200 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700'}`}>{label}</Link>)}</div>
      </section>)}
    </div>
  </main>;
}
