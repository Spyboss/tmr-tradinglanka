import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Table, Button, Card, Typography, DatePicker, Tag, message } from 'antd';
import { ArrowLeftOutlined, DownloadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import reportService from '../../services/reportService';
import { formatColomboDate } from '../../utils/formatDate';

const { Title, Text } = Typography;
const { RangePicker } = DatePicker;

const PREVIEW_LIMIT = 20;

/**
 * Spreadsheet export for the owner's accounting sheet. The CSV itself is built
 * and streamed by GET /api/reports/sales-export so the column order lives in one
 * place; this page only picks the date window and previews the first rows.
 *
 * The preview reuses the finance company sales list endpoint, which treats the
 * company filter as optional - so asking it for a date window alone returns every
 * bill. Cancelled bills and advance bookings are dropped here to match what the
 * CSV contains.
 */
const SalesExport = () => {
  const navigate = useNavigate();
  const [bills, setBills] = useState([]);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [dateRange, setDateRange] = useState(null);

  const buildParams = () => {
    const params = {};
    if (dateRange?.[0]) params.fromDate = dateRange[0].toISOString();
    if (dateRange?.[1]) params.toDate = dateRange[1].toISOString();
    return params;
  };

  const loadPreview = async () => {
    try {
      setLoading(true);
      const data = await reportService.getFinanceCompanySales({
        ...buildParams(),
        page: 1,
        limit: PREVIEW_LIMIT,
      });
      setBills((data.bills || []).filter(
        bill => bill.status !== 'cancelled' && bill.isAdvancePayment !== true
      ));
    } catch (err) {
      message.error(err.message || 'Failed to load preview');
      setBills([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateRange]);

  const handleExport = async () => {
    try {
      setExporting(true);
      const blob = await reportService.getSalesExportCsv(buildParams());
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `sales-export-${dayjs().format('YYYY-MM-DD')}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
      message.success('CSV downloaded');
    } catch (err) {
      message.error(err.message || 'Failed to export CSV');
    } finally {
      setExporting(false);
    }
  };

  const columns = [
    { title: 'DATE', key: 'billDate', width: 130, render: (_, r) => formatColomboDate(r.billDate) },
    { title: 'CUSTOMER NAME', dataIndex: 'customerName', key: 'customerName', width: 180, ellipsis: true },
    { title: 'ADDRESS', dataIndex: 'customerAddress', key: 'customerAddress', width: 220, ellipsis: true },
    { title: 'MODEL', dataIndex: 'bikeModel', key: 'bikeModel', width: 130 },
    { title: 'CHASIS NUMBER', dataIndex: 'chassisNumber', key: 'chassisNumber', width: 150 },
    { title: 'MOTOR NUMBER', dataIndex: 'motorNumber', key: 'motorNumber', width: 150 },
    {
      title: 'CASH SALE & DISCOUNT',
      key: 'billType',
      width: 150,
      render: (_, r) => (
        <Tag color={r.billType === 'cash' ? 'green' : 'blue'}>
          {r.billType === 'cash' ? 'CASH' : 'LEASE'}
        </Tag>
      ),
    },
    {
      title: 'LEASING PARTNER',
      key: 'financeCompanyName',
      width: 170,
      ellipsis: true,
      render: (_, r) => r.proforma?.financeCompanyName || '',
    },
    {
      title: 'COMPANY INCENTIVE',
      key: 'companyIncentive',
      width: 160,
      render: () => <Text type="secondary">blank in CSV</Text>,
    },
    {
      title: 'LEASING INCENTIVE',
      key: 'leasingIncentive',
      width: 160,
      render: () => <Text type="secondary">blank in CSV</Text>,
    },
  ];

  return (
    <div className="container mx-auto px-4 py-8">
      <Card className="shadow-sm">
        <div className="flex items-center gap-4 mb-2">
          <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/')} />
          <Title level={4} className="!mb-0">Sales Export</Title>
        </div>
        <Text type="secondary" className="block mb-6">
          Downloads every bill as a CSV for Excel. Cancelled bills and advance bookings are left out.
        </Text>

        <div className="flex flex-wrap items-end gap-4 mb-6">
          <div className="w-full sm:w-auto">
            <Text className="block mb-1 text-sm font-medium">Date Range</Text>
            <RangePicker
              value={dateRange}
              onChange={setDateRange}
              format="DD/MM/YYYY"
              className="w-full sm:w-auto"
            />
          </div>
          <Button type="primary" icon={<DownloadOutlined />} onClick={handleExport} loading={exporting}>
            Export CSV
          </Button>
        </div>

        <div className="flex flex-wrap gap-4 sm:gap-6 mb-4 p-4 bg-gray-50 dark:bg-gray-700 rounded-lg text-sm">
          <div>
            <Text type="secondary">Date window</Text>
            <div className="font-bold">
              {dateRange?.[0] ? dayjs(dateRange[0]).format('DD/MM/YYYY') : 'All time'}
              {dateRange?.[0] ? ' to ' : ''}
              {dateRange?.[1] ? dayjs(dateRange[1]).format('DD/MM/YYYY') : (dateRange?.[0] ? 'today' : '')}
            </div>
          </div>
          <div>
            <Text type="secondary">Preview rows</Text>
            <div className="font-bold">{bills.length}</div>
          </div>
        </div>

        <Text type="secondary" className="block mb-2 text-sm">
          Showing the first {PREVIEW_LIMIT} bills. The export contains every matching bill, not just this preview.
        </Text>
        <Text type="secondary" className="block mb-4 text-sm">
          In the file, a known leasing partner is written as its short code (SDF, LB, HNB, LOLC, PML, CCF, CEY)
          and an unrecognised name is written exactly as stored. The preview above always shows the stored name.
        </Text>

        <Table
          dataSource={bills}
          columns={columns}
          rowKey="_id"
          loading={loading}
          pagination={false}
          scroll={{ x: 'max-content' }}
          size="small"
        />
      </Card>
    </div>
  );
};

export default SalesExport;
