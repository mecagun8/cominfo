import Papa from 'papaparse';

export interface SheetData {
  headers: string[];
  rows: Record<string, string>[];
}

export const fetchGoogleSheet = async (sheetId: string): Promise<SheetData> => {
  const url = `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv`;
  
  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error('Failed to fetch spreadsheet data. Is it shared publicly?');
    }
    
    const csvData = await response.text();
    
    return new Promise((resolve, reject) => {
      Papa.parse(csvData, {
        header: true,
        skipEmptyLines: true,
        complete: (results) => {
          const rows = results.data as Record<string, string>[];
          const headers = (results.meta.fields && results.meta.fields.length > 0) 
            ? results.meta.fields 
            : (rows.length > 0 ? Object.keys(rows[0]) : []);
            
          resolve({
            headers,
            rows,
          });
        },
        error: (error: Error) => {
          reject(error);
        },
      });
    });
  } catch (error) {
    console.error('Error fetching sheet:', error);
    throw error;
  }
};
