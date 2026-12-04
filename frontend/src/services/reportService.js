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

export const getSalesExportCsv = async (params) => {
  try {
    const blob = await apiClient.get('/reports/sales-export', {
      params,
      responseType: 'blob',
    });
    return blob;
  } catch (error) {
    console.error('Error generating sales export CSV:', error);
    throw error;
  }
};

export default {
  getFinanceCompanySales,
  getFinanceCompanySalesPdf,
  getSalesExportCsv,
};
