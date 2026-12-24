export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      users: {
        Row: { id: string; name: string; created_at: string };
        Insert: { id: string; name?: string; created_at?: string };
        Update: { id?: string; name?: string; created_at?: string };
        Relationships: [];
      };
      settlements: {
        Row: {
          sheet_id: string;
          user_id: string;
          date: string;
          truck_num: string;
          dollie_num: string;
          to: string;
          from: string;
          pro_no: string;
          trailer_num: string;
          paysheet_num: string;
          pay: number | null;
          created_at: string;
        };
        Insert: {
          sheet_id?: string;
          user_id: string;
          date: string;
          truck_num: string;
          dollie_num: string;
          to: string;
          from: string;
          pro_no: string;
          trailer_num: string;
          paysheet_num: string;
          pay?: number | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["settlements"]["Insert"]>;
        Relationships: [];
      };
      weekly_bonuses: {
        Row: {
          id: string;
          user_id: string;
          week_start: string;
          name: string;
          amount: number;
          bonus_date: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          week_start: string;
          name: string;
          amount: number;
          bonus_date?: string | null;
          created_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["weekly_bonuses"]["Insert"]
        >;
        Relationships: [];
      };
      weekly_payments: {
        Row: {
          user_id: string;
          week_start: string;
          paid_date: string;
          amount: number;
          calculated_amount: number;
          created_at: string;
        };
        Insert: {
          user_id: string;
          week_start: string;
          paid_date: string;
          amount: number;
          calculated_amount: number;
          created_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["weekly_payments"]["Insert"]
        >;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      recent_actions: {
        Args: Record<string, never>;
        Returns: {
          action_id: string;
          created_at: string;
          table_name: string;
          row_count: number;
          paysheet_nums: string[] | null;
          first_old: Json;
          first_new: Json;
          undone: boolean;
        }[];
      };
      undo_action: {
        Args: { target: string; redo?: boolean };
        Returns: undefined;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

export type UserProfile = Database["public"]["Tables"]["users"]["Row"];
export type Settlement = Database["public"]["Tables"]["settlements"]["Row"];
export type WeeklyBonus = Database["public"]["Tables"]["weekly_bonuses"]["Row"];
export type WeeklyPayment =
  Database["public"]["Tables"]["weekly_payments"]["Row"];
export type SettlementInsert =
  Database["public"]["Tables"]["settlements"]["Insert"];
export type RecentAction =
  Database["public"]["Functions"]["recent_actions"]["Returns"][number];
