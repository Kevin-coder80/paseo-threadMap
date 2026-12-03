export type SelectionState = { selectedCardId: string | null; nativeActiveAgentId: string | null; composerTargetAgentId: string | null };
export class SelectionStore {
  private state: SelectionState;
  constructor(nativeActiveAgentId: string | null = null) { this.state = { selectedCardId: null, nativeActiveAgentId, composerTargetAgentId: null }; }
  getState(): SelectionState { return { ...this.state }; }
  selectCard(id: string | null): void { this.state.selectedCardId = id; }
  setNativeActiveAgent(id: string | null): void { this.state.nativeActiveAgentId = id; }
  setComposerTargetAgent(id: string | null): void { this.state.composerTargetAgentId = id; }
}
