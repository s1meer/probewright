import {
  checkBatch,
  type Action,
  type BatchResult,
  type QaConfig,
} from '@probewright/core';

export function gateBatch(actions: Action[], config: QaConfig): BatchResult {
  return checkBatch(
    actions,
    config.scope.allowedHosts,
    config.budgets.maxActionsPerBatch,
  );
}
