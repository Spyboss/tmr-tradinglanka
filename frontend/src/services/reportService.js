import apiClient from '../config/apiClient';

export const getFinanceCompanySales = async (params) => {
  try {
    const data = await apiClient.get('/reports/finance-company-sales', { params });
    return data;
  } catch (error) {
    console.error('Error fetching finance company sales report:', error);
    throw error;
  }
};

export const getFinanceCompanySalesPdf = async (params) => {
  try {
    const blob = await apiClient.get('/reports/finance-company-sales/pdf', { params });
    return blob;
  } catch (error) {
    console.error('Error generating finance company sales PDF:', error);
    throw error;
  }
};

/**
 * The sales report: rows, column headers and totals, all prepared server-side
 * so the preview describes exactly what the CSV and PDF downloads contain.
 */
export const getSalesReport = async (params) => {
  try {
    const data = await apiClient.get('/reports/sales-report', { params });
    return data;
  } catch (error) {
    console.error('Error fetching sales report:', error);
    throw error;
  }
};

export const getSalesReportCsv = async (params) => {
  try {
    const blob = await apiClient.get('/reports/sales-report/csv', { params, responseType: 'blob' });
    return blob;
  } catch (error) {
    console.error('Error generating sales report CSV:', error);
    throw error;
  }
};

export const getSalesReportPdf = async (params) => {
  try {
    const blob = await apiClient.get('/reports/sales-report/pdf', { params });
    return blob;
  } catch (error) {
    console.error('Error generating sales report PDF:', error);
    throw error;
  }
};

export default {
  getFinanceCompanySales,
  getFinanceCompanySalesPdf,
  getSalesReport,
  getSalesReportCsv,
  getSalesReportPdf,
};
