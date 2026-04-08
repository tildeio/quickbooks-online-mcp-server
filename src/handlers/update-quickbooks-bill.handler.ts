import { quickbooksClient } from "../clients/quickbooks-client.js";
import { ToolResponse } from "../types/tool-response.js";
import { formatError } from "../helpers/format-error.js";

/**
 * Update a bill in QuickBooks Online
 */
export async function updateQuickbooksBill(bill: any): Promise<ToolResponse<any>> {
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
      quickbooks.updateBill(transformedBill, (err: any, updatedBill: any) => {
        if (err) {
          resolve({
            result: null,
            isError: true,
            error: formatError(err),
          });
        } else {
          resolve({
            result: updatedBill,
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