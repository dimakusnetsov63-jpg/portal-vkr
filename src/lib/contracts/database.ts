export type ContractListRow = {
  id: string;
  project: string;
  template_label: string;
  party_name: string;
  signed_on: string;
  created_at: string;
};

type ContractRow = ContractListRow & { created_by: string; document_base64: string };
type ContractInsert = Omit<ContractRow, "created_by" | "created_at">;

export type ContractsDatabase = {
  public: {
    Tables: {
      project_contracts: { Row: ContractRow; Insert: ContractInsert; Update: Record<never, never>; Relationships: [] };
    };
    Views: Record<never, never>;
    Functions: Record<never, never>;
  };
};

export const contractListColumns = "id,project,template_label,party_name,signed_on,created_at";
