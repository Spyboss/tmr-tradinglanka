import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Table, Button, Card, Typography, DatePicker, Select, Tag, message } from 'antd';
import { ArrowLeftOutlined, FileExcelOutlined, FilePdfOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import reportService from '../../services/reportService';

const { Title, Text } = Typography;
const { RangePicker } = DatePicker;

/** Row keys behind the column headers the server sends, in the same order. */
const ROW_KEYS = [
  'date',
  'customerName',
  'address',
  'model',
  'chassisNumber',
  'motorNumber',
  'saleType',
  'leasingPartner',
  'companyIncentive',
  'leasingIncentive',
];

const DEFAULT_COLUMNS = ROW_KEYS;

const COLUMN_WIDTHS = [110, 170, 220, 130, 145, 145, 150, 120, 140, 140];

const formatCurrency = (value = 0) => `Rs. ${Number(value).toLocaleString()}`;

/**
 * Sales report: one table, two outputs.
 *
 * Rows, headers and totals all come from GET /api/reports/sales-report, so what
 * is on screen is what the CSV and the PDF contain. The filters are Period and
 * Type; whatever is chosen applies to all three.
 */
const SalesReport = () => {
  const navigate = useNavigate();
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(null);
  const [dateRange, setDateRange] = useState(null);
  const [billType, setBillType] = useState(null);

  const buildParams = () => {
    const params = {};
    if (dateRange?.[0]) params.fromDate = dateRange[0].toISOString();
    if (dateRange?.[1]) params.toDate = dateRange[1].toISOString();
    if (billType) params.billType = billType;
    return params;
  };

  const loadReport = async () => {
    try {
      setLoading(true);
      const data = await reportService.getSalesReport(buildParams());
      setReport(data);
    } catch (err) {
      message.error(err.message || 'Could not load the sales report');
      setReport(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateRange, billType]);

  const download = async (format) => {
    try {
      setExporting(format);
      const blob =
        format === 'pdf'
          ? await reportService.getSalesReportPdf(buildParams())
          : await reportService.getSalesReportCsv(buildParams());
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `sales-report-${dayjs().format('YYYY-MM-DD')}.${format}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
      message.success(`${format.toUpperCase()} downloaded`);
    } catch (err) {
      message.error(err.message || 'Could not generate the file');
    } finally {
      setExporting(null);
    }
  };

  const summary = report?.summary;
  const columns = (report?.columns || DEFAULT_COLUMNS).map((title, index) => ({
    title,
    key: ROW_KEYS[index],
    dataIndex: ROW_KEYS[index],
    width: COLUMN_WIDTHS[index],
    ellipsis: index === 1 || index === 2,
    render: index === 6
      ? (value) => (
          <Tag color={value === 'CASH' ? 'green' : 'blue'}>{value}</Tag>
        )
      : undefined,
  }));

  return (
    <div className="container mx-auto px-4 py-8">
      <Card className="shadow-sm">
        <div className="flex items-center gap-4 mb-6">
          <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/')} />
          <Title level={4} className="!mb-0">Sales Report</Title>
        </div>

        <div className="flex flex-wrap items-end gap-4 mb-6">
          <div className="w-full sm:w-auto">
            <Text className="block mb-1 text-sm font-medium">Period</Text>
            <RangePicker
              value={dateRange}
              onChange={setDateRange}
              format="DD/MM/YYYY"
              className="w-full sm:w-auto"
            />
          </div>
          <div className="w-full sm:w-auto">
            <Text className="block mb-1 text-sm font-medium">Type</Text>
            <Select
              value={billType || 'all'}
              onChange={(value) => setBillType(value === 'all' ? null : value)}
              className="w-full sm:w-[140px]"
              options={[
                { label: 'All', value: 'all' },
                { label: 'Cash', value: 'cash' },
                { label: 'Leasing', value: 'leasing' },
              ]}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="primary"
              icon={<FilePdfOutlined />}
              onClick={() => download('pdf')}
              loading={exporting === 'pdf'}
            >
              PDF
            </Button>
            <Button
              icon={<FileExcelOutlined />}
              onClick={() => download('csv')}
              loading={exporting === 'csv'}
            >
              CSV (Excel)
            </Button>
          </div>
        </div>

        {summary && (
          <div className="flex flex-wrap gap-4 sm:gap-8 mb-4 p-4 bg-gray-50 dark:bg-gray-700 rounded-lg text-sm">
            <div><Text type="secondary">Period</Text><div className="font-bold">{report.period}</div></div>
            <div><Text type="secondary">Bills</Text><div className="font-bold">{summary.rows}</div></div>
            <div><Text type="secondary">Cash</Text><div className="font-bold">{summary.cash}</div></div>
            <div><Text type="secondary">Leasing</Text><div className="font-bold">{summary.leasing}</div></div>
            <div><Text type="secondary">Value</Text><div className="font-bold">{formatCurrency(summary.value)}</div></div>
          </div>
        )}

        <Table
          dataSource={(report?.rows || []).map((row, index) => ({ ...row, _key: index }))}
          columns={columns}
          rowKey="_key"
          loading={loading}
          pagination={{ defaultPageSize: 25, showSizeChanger: false }}
          scroll={{ x: 'max-content', y: 480 }}
          size="small"
          locale={{ emptyText: 'No sales in this period' }}
          summary={() => (
            <Table.Summary fixed>
              <Table.Summary.Row>
                <Table.Summary.Cell index={0}>
                  <Text strong>Total</Text>
                </Table.Summary.Cell>
                {columns.slice(1).map((column, index) => {
                  const isLast = index === columns.length - 2;
                  return (
                    <Table.Summary.Cell
                      key={column.key}
                      index={index + 1}
                      align={isLast ? 'right' : undefined}
                    >
                      {isLast && summary ? (
                        <Text strong>{`${summary.rows} bills · ${formatCurrency(summary.value)}`}</Text>
                      ) : null}
                    </Table.Summary.Cell>
                  );
                })}
              </Table.Summary.Row>
            </Table.Summary>
          )}
        />
      </Card>
    </div>
  );
};

export default SalesReport;
