export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      api_usage: {
        Row: {
          calls: number
          day: string
          provider: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          calls?: number
          day: string
          provider: string
          updated_at?: string
        }
        Update: {
          calls?: number
          day?: string
          provider?: string
          updated_at?: string
        }
        Relationships: []
      }
      daily_prices: {
        Row: {
          adjusted_close: number | null
          close: number
          date: string
          fetched_at: string
          high: number | null
          low: number | null
          open: number | null
          source: string
          ticker: string
          volume: number | null
        }
        ComputedFields: never
        Insert: {
          adjusted_close?: number | null
          close: number
          date: string
          fetched_at?: string
          high?: number | null
          low?: number | null
          open?: number | null
          source: string
          ticker: string
          volume?: number | null
        }
        Update: {
          adjusted_close?: number | null
          close?: number
          date?: string
          fetched_at?: string
          high?: number | null
          low?: number | null
          open?: number | null
          source?: string
          ticker?: string
          volume?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "daily_prices_ticker_fkey"
            columns: ["ticker"]
            isOneToOne: false
            referencedRelation: "securities"
            referencedColumns: ["ticker"]
          },
        ]
      }
      quotes_cache: {
        Row: {
          change_pct: number | null
          fetched_at: string
          high: number | null
          low: number | null
          open: number | null
          previous_close: number | null
          price: number
          quote_time: string
          source: string
          ticker: string
          volume: number | null
        }
        ComputedFields: never
        Insert: {
          change_pct?: number | null
          fetched_at?: string
          high?: number | null
          low?: number | null
          open?: number | null
          previous_close?: number | null
          price: number
          quote_time: string
          source: string
          ticker: string
          volume?: number | null
        }
        Update: {
          change_pct?: number | null
          fetched_at?: string
          high?: number | null
          low?: number | null
          open?: number | null
          previous_close?: number | null
          price?: number
          quote_time?: string
          source?: string
          ticker?: string
          volume?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "quotes_cache_ticker_fkey"
            columns: ["ticker"]
            isOneToOne: true
            referencedRelation: "securities"
            referencedColumns: ["ticker"]
          },
        ]
      }
      securities: {
        Row: {
          aliases: string[]
          created_at: string
          currency: string
          exchange: string
          in_cac40: boolean
          isin: string
          name: string
          ticker: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          aliases?: string[]
          created_at?: string
          currency?: string
          exchange: string
          in_cac40?: boolean
          isin: string
          name: string
          ticker: string
          updated_at?: string
        }
        Update: {
          aliases?: string[]
          created_at?: string
          currency?: string
          exchange?: string
          in_cac40?: boolean
          isin?: string
          name?: string
          ticker?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      increment_api_usage: {
        Args: { p_calls?: number; p_day?: string; p_provider: string }
        Returns: number
      }
      sync_api_usage: {
        Args: { p_day?: string; p_observed_calls: number; p_provider: string }
        Returns: number
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
