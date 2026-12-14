import {
  createTableHook,
  tableFeatures,
  rowPaginationFeature,
} from '@tanstack/react-table';

const hook = createTableHook({
  features: tableFeatures({
    rowPaginationFeature,
  }),
});

export const useAppTable = hook.useAppTable;
export const createAppColumnHelper = hook.createAppColumnHelper;
