import { quickbooksClient } from "../clients/quickbooks-client.js";
import { ToolResponse } from "../types/tool-response.js";
import { formatError } from "../helpers/format-error.js";

/**
 * Create a bill in QuickBooks Online
 */
export async function createQuickbooksBill(bill: any): Promise<ToolResponse<any>> {
  try {
    await quickbooksClient.authenticate();
    const quickbooks = quickbooksClient.getQuickbooks();

    // Transform line items: nest AccountRef inside AccountBasedExpenseLineDetail
    // as required by the QBO API
    const transformedBill = {
      ...bill,
      Line: bill.Line?.map((line: any) => {
        const { AccountRef, Description, Amount, DetailType } = line;
        return {
          Amount,
          DetailType,
          Description,
          AccountBasedExpenseLineDetail: {
            AccountRef,
          },
        };
      }),
    };

    return new Promise((resolve) => {
      quickbooks.createBill(transformedBill, (err: any, createdBill: any) => {
        if (err) {
          console.error('QBO createBill error:', JSON.stringify(err, null, 2));
          resolve({
            result: null,
            isError: true,
            error: `Error: ${JSON.stringify(err)}`,
          });
        } else {
          resolve({
            result: createdBill,
            isError: false,
            error: null,
          });
        }
      });
    });
  } catch (error) {
    return {
      result: null,
      isError: true,
      error: formatError(error),
    };
  }
} 