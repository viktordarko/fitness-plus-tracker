export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      bulk_action_items: {
        Row: {
          bulk_action_id: number;
          prev_done_on: string | null;
          prev_existed: boolean;
          prev_is_done: boolean;
          prev_last_bulk_action_id: number | null;
          user_id: string;
          workout_id: string;
        };
        ComputedFields: never;
        Insert: {
          bulk_action_id: number;
          prev_done_on?: string | null;
          prev_existed: boolean;
          prev_is_done: boolean;
          prev_last_bulk_action_id?: number | null;
          user_id: string;
          workout_id: string;
        };
        Update: {
          bulk_action_id?: number;
          prev_done_on?: string | null;
          prev_existed?: boolean;
          prev_is_done?: boolean;
          prev_last_bulk_action_id?: number | null;
          user_id?: string;
          workout_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bulk_action_items_bulk_action_id_fkey";
            columns: ["bulk_action_id"];
            isOneToOne: false;
            referencedRelation: "bulk_actions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bulk_action_items_prev_last_bulk_action_id_fkey";
            columns: ["prev_last_bulk_action_id"];
            isOneToOne: false;
            referencedRelation: "bulk_actions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bulk_action_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bulk_action_items_workout_id_fkey";
            columns: ["workout_id"];
            isOneToOne: false;
            referencedRelation: "workouts";
            referencedColumns: ["id"];
          },
        ];
      };
      bulk_actions: {
        Row: {
          affected: number;
          client_key: string;
          created_at: string;
          criteria: NonNullable<Json>;
          done_on: string | null;
          id: number;
          op: Database["public"]["Enums"]["bulk_op"];
          undone_at: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          affected?: number;
          client_key: string;
          created_at?: string;
          criteria: NonNullable<Json>;
          done_on?: string | null;
          id?: never;
          op: Database["public"]["Enums"]["bulk_op"];
          undone_at?: string | null;
          user_id?: string;
        };
        Update: {
          affected?: number;
          client_key?: string;
          created_at?: string;
          criteria?: NonNullable<Json>;
          done_on?: string | null;
          id?: never;
          op?: Database["public"]["Enums"]["bulk_op"];
          undone_at?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bulk_actions_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      comments: {
        Row: {
          body: string;
          created_at: string;
          id: string;
          moderated_at: string | null;
          moderated_by: string | null;
          status: Database["public"]["Enums"]["comment_status"];
          updated_at: string;
          user_id: string;
          workout_id: string;
        };
        ComputedFields: never;
        Insert: {
          body: string;
          created_at?: string;
          id?: string;
          moderated_at?: string | null;
          moderated_by?: string | null;
          status?: Database["public"]["Enums"]["comment_status"];
          updated_at?: string;
          user_id?: string;
          workout_id: string;
        };
        Update: {
          body?: string;
          created_at?: string;
          id?: string;
          moderated_at?: string | null;
          moderated_by?: string | null;
          status?: Database["public"]["Enums"]["comment_status"];
          updated_at?: string;
          user_id?: string;
          workout_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "comments_moderated_by_fkey";
            columns: ["moderated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "comments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "comments_workout_id_fkey";
            columns: ["workout_id"];
            isOneToOne: false;
            referencedRelation: "workouts";
            referencedColumns: ["id"];
          },
        ];
      };
      modalities: {
        Row: {
          has_trainer: boolean;
          healthkit_activity_type: string | null;
          id: number;
          kind: Database["public"]["Enums"]["modality_kind"];
          name: string;
          seatable_table: string | null;
          slug: string;
          sort: number;
        };
        ComputedFields: never;
        Insert: {
          has_trainer?: boolean;
          healthkit_activity_type?: string | null;
          id?: never;
          kind?: Database["public"]["Enums"]["modality_kind"];
          name: string;
          seatable_table?: string | null;
          slug: string;
          sort?: number;
        };
        Update: {
          has_trainer?: boolean;
          healthkit_activity_type?: string | null;
          id?: never;
          kind?: Database["public"]["Enums"]["modality_kind"];
          name?: string;
          seatable_table?: string | null;
          slug?: string;
          sort?: number;
        };
        Relationships: [];
      };
      people: {
        Row: {
          apple_contributor_id: string | null;
          bio: string | null;
          created_at: string;
          display_name: string;
          full_name: string | null;
          id: string;
          role: Database["public"]["Enums"]["person_role"];
          slug: string;
          status: Database["public"]["Enums"]["person_status"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          apple_contributor_id?: string | null;
          bio?: string | null;
          created_at?: string;
          display_name: string;
          full_name?: string | null;
          id?: string;
          role?: Database["public"]["Enums"]["person_role"];
          slug: string;
          status?: Database["public"]["Enums"]["person_status"];
          updated_at?: string;
        };
        Update: {
          apple_contributor_id?: string | null;
          bio?: string | null;
          created_at?: string;
          display_name?: string;
          full_name?: string | null;
          id?: string;
          role?: Database["public"]["Enums"]["person_role"];
          slug?: string;
          status?: Database["public"]["Enums"]["person_status"];
          updated_at?: string;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          created_at: string;
          display_name: string | null;
          hidden_modalities: string[];
          id: string;
          role: Database["public"]["Enums"]["app_role"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          display_name?: string | null;
          hidden_modalities?: string[];
          id: string;
          role?: Database["public"]["Enums"]["app_role"];
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          display_name?: string | null;
          hidden_modalities?: string[];
          id?: string;
          role?: Database["public"]["Enums"]["app_role"];
          updated_at?: string;
        };
        Relationships: [];
      };
      program_episodes: {
        Row: {
          position: number;
          program_id: string;
          week: number | null;
          week_theme: string | null;
          workout_id: string;
        };
        ComputedFields: never;
        Insert: {
          position: number;
          program_id: string;
          week?: number | null;
          week_theme?: string | null;
          workout_id: string;
        };
        Update: {
          position?: number;
          program_id?: string;
          week?: number | null;
          week_theme?: string | null;
          workout_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "program_episodes_program_id_fkey";
            columns: ["program_id"];
            isOneToOne: false;
            referencedRelation: "programs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "program_episodes_workout_id_fkey";
            columns: ["workout_id"];
            isOneToOne: false;
            referencedRelation: "workouts";
            referencedColumns: ["id"];
          },
        ];
      };
      programs: {
        Row: {
          apple_id: string | null;
          artwork_url: string | null;
          created_at: string;
          description: string | null;
          id: string;
          modality_id: number | null;
          name: string;
          overrides: NonNullable<Json>;
          slug: string;
          source: Database["public"]["Enums"]["catalog_source"];
          source_base: string | null;
          source_missing_at: string | null;
          source_table: string | null;
          synced: NonNullable<Json>;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          apple_id?: string | null;
          artwork_url?: string | null;
          created_at?: string;
          description?: string | null;
          id?: string;
          modality_id?: number | null;
          name: string;
          overrides?: NonNullable<Json>;
          slug: string;
          source: Database["public"]["Enums"]["catalog_source"];
          source_base?: string | null;
          source_missing_at?: string | null;
          source_table?: string | null;
          synced?: NonNullable<Json>;
          updated_at?: string;
        };
        Update: {
          apple_id?: string | null;
          artwork_url?: string | null;
          created_at?: string;
          description?: string | null;
          id?: string;
          modality_id?: number | null;
          name?: string;
          overrides?: NonNullable<Json>;
          slug?: string;
          source?: Database["public"]["Enums"]["catalog_source"];
          source_base?: string | null;
          source_missing_at?: string | null;
          source_table?: string | null;
          synced?: NonNullable<Json>;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "programs_modality_id_fkey";
            columns: ["modality_id"];
            isOneToOne: false;
            referencedRelation: "modalities";
            referencedColumns: ["id"];
          },
        ];
      };
      sync_runs: {
        Row: {
          counts: Json | null;
          diff_sample: Json | null;
          error: string | null;
          finished_at: string | null;
          forced: boolean;
          guard: Json | null;
          id: number;
          mode: string;
          source_info: Json | null;
          started_at: string;
          started_by: string | null;
          status: Database["public"]["Enums"]["sync_status"];
          trigger: string;
          warnings: Json | null;
        };
        ComputedFields: never;
        Insert: {
          counts?: Json | null;
          diff_sample?: Json | null;
          error?: string | null;
          finished_at?: string | null;
          forced?: boolean;
          guard?: Json | null;
          id?: never;
          mode: string;
          source_info?: Json | null;
          started_at?: string;
          started_by?: string | null;
          status?: Database["public"]["Enums"]["sync_status"];
          trigger: string;
          warnings?: Json | null;
        };
        Update: {
          counts?: Json | null;
          diff_sample?: Json | null;
          error?: string | null;
          finished_at?: string | null;
          forced?: boolean;
          guard?: Json | null;
          id?: never;
          mode?: string;
          source_info?: Json | null;
          started_at?: string;
          started_by?: string | null;
          status?: Database["public"]["Enums"]["sync_status"];
          trigger?: string;
          warnings?: Json | null;
        };
        Relationships: [];
      };
      tag_aliases: {
        Row: {
          created_at: string;
          kind: Database["public"]["Enums"]["tag_kind"];
          source_value: string;
          tag_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          kind: Database["public"]["Enums"]["tag_kind"];
          source_value: string;
          tag_id: string;
        };
        Update: {
          created_at?: string;
          kind?: Database["public"]["Enums"]["tag_kind"];
          source_value?: string;
          tag_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "tag_aliases_tag_id_fkey";
            columns: ["tag_id"];
            isOneToOne: false;
            referencedRelation: "tags";
            referencedColumns: ["id"];
          },
        ];
      };
      tags: {
        Row: {
          created_at: string;
          id: string;
          kind: Database["public"]["Enums"]["tag_kind"];
          label: string;
          slug: string;
          sort: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          kind: Database["public"]["Enums"]["tag_kind"];
          label: string;
          slug: string;
          sort?: number;
        };
        Update: {
          created_at?: string;
          id?: string;
          kind?: Database["public"]["Enums"]["tag_kind"];
          label?: string;
          slug?: string;
          sort?: number;
        };
        Relationships: [];
      };
      user_workouts: {
        Row: {
          created_at: string;
          difficulty: Database["public"]["Enums"]["difficulty"] | null;
          done_on: string | null;
          is_done: boolean;
          last_bulk_action_id: number | null;
          thumb: number | null;
          updated_at: string;
          user_id: string;
          workout_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          difficulty?: Database["public"]["Enums"]["difficulty"] | null;
          done_on?: string | null;
          is_done?: boolean;
          last_bulk_action_id?: number | null;
          thumb?: number | null;
          updated_at?: string;
          user_id?: string;
          workout_id: string;
        };
        Update: {
          created_at?: string;
          difficulty?: Database["public"]["Enums"]["difficulty"] | null;
          done_on?: string | null;
          is_done?: boolean;
          last_bulk_action_id?: number | null;
          thumb?: number | null;
          updated_at?: string;
          user_id?: string;
          workout_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_workouts_last_bulk_action_fkey";
            columns: ["last_bulk_action_id"];
            isOneToOne: false;
            referencedRelation: "bulk_actions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "user_workouts_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "user_workouts_workout_id_fkey";
            columns: ["workout_id"];
            isOneToOne: false;
            referencedRelation: "workouts";
            referencedColumns: ["id"];
          },
        ];
      };
      workout_notes: {
        Row: {
          body: string;
          created_at: string;
          updated_at: string;
          user_id: string;
          workout_id: string;
        };
        ComputedFields: never;
        Insert: {
          body: string;
          created_at?: string;
          updated_at?: string;
          user_id?: string;
          workout_id: string;
        };
        Update: {
          body?: string;
          created_at?: string;
          updated_at?: string;
          user_id?: string;
          workout_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "workout_notes_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "workout_notes_workout_id_fkey";
            columns: ["workout_id"];
            isOneToOne: false;
            referencedRelation: "workouts";
            referencedColumns: ["id"];
          },
        ];
      };
      workout_source_raw: {
        Row: {
          raw: NonNullable<Json>;
          workout_id: string;
        };
        ComputedFields: never;
        Insert: {
          raw: NonNullable<Json>;
          workout_id: string;
        };
        Update: {
          raw?: NonNullable<Json>;
          workout_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "workout_source_raw_workout_id_fkey";
            columns: ["workout_id"];
            isOneToOne: true;
            referencedRelation: "workouts";
            referencedColumns: ["id"];
          },
        ];
      };
      workout_tags: {
        Row: {
          tag_id: string;
          workout_id: string;
        };
        ComputedFields: never;
        Insert: {
          tag_id: string;
          workout_id: string;
        };
        Update: {
          tag_id?: string;
          workout_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "workout_tags_tag_id_fkey";
            columns: ["tag_id"];
            isOneToOne: false;
            referencedRelation: "tags";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "workout_tags_workout_id_fkey";
            columns: ["workout_id"];
            isOneToOne: false;
            referencedRelation: "workouts";
            referencedColumns: ["id"];
          },
        ];
      };
      workouts: {
        Row: {
          apple_id: string | null;
          archived: boolean;
          artwork_url: string | null;
          attrs: NonNullable<Json>;
          created_at: string;
          description: string | null;
          detail_sections: NonNullable<Json>;
          dumbbell_count: number | null;
          duration_min: number | null;
          episode: number | null;
          exact_duration_ms: number | null;
          format_summary: string | null;
          id: string;
          last_sync_run_id: number | null;
          link_url: string | null;
          modality_id: number;
          music_genre: string | null;
          overrides: NonNullable<Json>;
          person_id: string | null;
          playlist_url: string | null;
          prenatal: boolean;
          release_date: string | null;
          release_kind: Database["public"]["Enums"]["release_kind"];
          release_week: string | null;
          search_text: string;
          search_tsv: unknown;
          source: Database["public"]["Enums"]["catalog_source"];
          source_base: string | null;
          source_ctime: string | null;
          source_missing_at: string | null;
          source_missing_reviewed_at: string | null;
          source_mtime: string | null;
          source_notes: string | null;
          source_row_id: string | null;
          source_table: string | null;
          synced: NonNullable<Json>;
          synced_hash: string | null;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          apple_id?: string | null;
          archived?: boolean;
          artwork_url?: string | null;
          attrs?: NonNullable<Json>;
          created_at?: string;
          description?: string | null;
          detail_sections?: NonNullable<Json>;
          dumbbell_count?: number | null;
          duration_min?: number | null;
          episode?: number | null;
          exact_duration_ms?: number | null;
          format_summary?: string | null;
          id?: string;
          last_sync_run_id?: number | null;
          link_url?: string | null;
          modality_id: number;
          music_genre?: string | null;
          overrides?: NonNullable<Json>;
          person_id?: string | null;
          playlist_url?: string | null;
          prenatal?: boolean;
          release_date?: string | null;
          release_kind?: Database["public"]["Enums"]["release_kind"];
          release_week?: never;
          search_text?: string;
          search_tsv?: never;
          source: Database["public"]["Enums"]["catalog_source"];
          source_base?: string | null;
          source_ctime?: string | null;
          source_missing_at?: string | null;
          source_missing_reviewed_at?: string | null;
          source_mtime?: string | null;
          source_notes?: string | null;
          source_row_id?: string | null;
          source_table?: string | null;
          synced?: NonNullable<Json>;
          synced_hash?: string | null;
          title: string;
          updated_at?: string;
        };
        Update: {
          apple_id?: string | null;
          archived?: boolean;
          artwork_url?: string | null;
          attrs?: NonNullable<Json>;
          created_at?: string;
          description?: string | null;
          detail_sections?: NonNullable<Json>;
          dumbbell_count?: number | null;
          duration_min?: number | null;
          episode?: number | null;
          exact_duration_ms?: number | null;
          format_summary?: string | null;
          id?: string;
          last_sync_run_id?: number | null;
          link_url?: string | null;
          modality_id?: number;
          music_genre?: string | null;
          overrides?: NonNullable<Json>;
          person_id?: string | null;
          playlist_url?: string | null;
          prenatal?: boolean;
          release_date?: string | null;
          release_kind?: Database["public"]["Enums"]["release_kind"];
          release_week?: never;
          search_text?: string;
          search_tsv?: never;
          source?: Database["public"]["Enums"]["catalog_source"];
          source_base?: string | null;
          source_ctime?: string | null;
          source_missing_at?: string | null;
          source_missing_reviewed_at?: string | null;
          source_mtime?: string | null;
          source_notes?: string | null;
          source_row_id?: string | null;
          source_table?: string | null;
          synced?: NonNullable<Json>;
          synced_hash?: string | null;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "workouts_last_sync_run_fkey";
            columns: ["last_sync_run_id"];
            isOneToOne: false;
            referencedRelation: "sync_runs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "workouts_modality_id_fkey";
            columns: ["modality_id"];
            isOneToOne: false;
            referencedRelation: "modalities";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "workouts_person_id_fkey";
            columns: ["person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      admin_data_issues: { Args: Record<PropertyKey, never>; Returns: Json };
      admin_delete_unused_person: { Args: { p_id: string }; Returns: undefined };
      admin_delete_unused_tag: { Args: { p_id: string }; Returns: undefined };
      admin_merge_tags: { Args: { p_from: string; p_into: string }; Returns: Json };
      admin_save_workout: {
        Args: {
          p_archived?: boolean;
          p_columns: Json;
          p_expected_updated_at?: string;
          p_id: string;
          p_overrides: Json;
          p_tag_ids: string[];
        };
        Returns: string;
      };
      admin_set_search_text: { Args: { p_rows: Json }; Returns: number };
      bulk_set_done: {
        Args: {
          p_client_key?: string;
          p_criteria: Json;
          p_done_on?: string;
          p_dry_run?: boolean;
          p_expected_change_count?: number;
          p_op: Database["public"]["Enums"]["bulk_op"];
        };
        Returns: Json;
      };
      count_workouts: { Args: { p?: Json }; Returns: Json };
      filter_options: { Args: Record<PropertyKey, never>; Returns: Json };
      filter_workouts: {
        Args: { p?: Json };
        Returns: {
          apple_id: string | null;
          archived: boolean;
          artwork_url: string | null;
          attrs: NonNullable<Json>;
          created_at: string;
          description: string | null;
          detail_sections: NonNullable<Json>;
          dumbbell_count: number | null;
          duration_min: number | null;
          episode: number | null;
          exact_duration_ms: number | null;
          format_summary: string | null;
          id: string;
          last_sync_run_id: number | null;
          link_url: string | null;
          modality_id: number;
          music_genre: string | null;
          overrides: NonNullable<Json>;
          person_id: string | null;
          playlist_url: string | null;
          prenatal: boolean;
          release_date: string | null;
          release_kind: Database["public"]["Enums"]["release_kind"];
          release_week: string | null;
          search_text: string;
          search_tsv: unknown;
          source: Database["public"]["Enums"]["catalog_source"];
          source_base: string | null;
          source_ctime: string | null;
          source_missing_at: string | null;
          source_missing_reviewed_at: string | null;
          source_mtime: string | null;
          source_notes: string | null;
          source_row_id: string | null;
          source_table: string | null;
          synced: NonNullable<Json>;
          synced_hash: string | null;
          title: string;
          updated_at: string;
        }[];
        SetofOptions: {
          from: "*";
          to: "workouts";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean };
      ping: { Args: Record<PropertyKey, never>; Returns: Json };
      save_workout_note: {
        Args: { p_body: string; p_expected_updated_at?: string; p_workout_id: string };
        Returns: Json;
      };
      search_workouts: {
        Args: { p?: Json; p_after_date?: string; p_after_id?: string; p_limit?: number };
        Returns: {
          apple_id: string;
          artwork_url: string;
          difficulty: Database["public"]["Enums"]["difficulty"];
          done_on: string;
          duration_min: number;
          episode: number;
          has_note: boolean;
          id: string;
          is_done: boolean;
          modality_name: string;
          modality_slug: string;
          music_genre: string;
          person_name: string;
          person_slug: string;
          release_date: string;
          release_kind: Database["public"]["Enums"]["release_kind"];
          thumb: number;
          title: string;
        }[];
      };
      set_workout_done: {
        Args: { p_done: boolean; p_done_on?: string; p_replace_date?: boolean; p_workout_id: string };
        Returns: {
          created_at: string;
          difficulty: Database["public"]["Enums"]["difficulty"] | null;
          done_on: string | null;
          is_done: boolean;
          last_bulk_action_id: number | null;
          thumb: number | null;
          updated_at: string;
          user_id: string;
          workout_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "user_workouts";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      stats_completion: {
        Args: { p?: Json; p_dim: string };
        Returns: {
          bucket: string;
          done: number;
          total: number;
        }[];
      };
      stats_idle_periods: {
        Args: { p?: Json; p_min_weeks?: number };
        Returns: {
          from_week: string;
          released: number;
          to_week: string;
          weeks: number;
        }[];
      };
      stats_missing: {
        Args: { p?: Json };
        Returns: {
          done: number;
          missing: number;
          missing_ranges: string;
          modality: string;
          modality_slug: string;
          newest_missing: string;
          oldest_missing: string;
          person: string;
          person_slug: string;
          repeated_episodes: number[];
          total: number;
        }[];
      };
      stats_release_weeks: {
        Args: { p?: Json; p_from?: string; p_to?: string };
        Returns: {
          done: number;
          released: number;
          week_start: string;
        }[];
      };
      stats_summary: { Args: { p_today?: string }; Returns: Json };
      sync_apply_programs: { Args: { p_programs: Json; p_run_id: number }; Returns: Json };
      sync_apply_workouts: { Args: { p_rows: Json; p_run_id: number }; Returns: Json };
      sync_release_apple_ids: { Args: { p_ids: string[] }; Returns: number };
      undo_bulk_action: { Args: { p_action_id: number }; Returns: Json };
    };
    Enums: {
      app_role: "user" | "admin";
      bulk_op: "mark_done" | "mark_undone";
      catalog_source: "seatable" | "manual" | "apple";
      comment_status: "pending" | "published" | "hidden";
      difficulty: "easy" | "medium" | "hard";
      modality_kind: "video" | "audio" | "meditation";
      person_role: "trainer" | "guest" | "coach";
      person_status: "active" | "departed";
      release_kind: "weekly" | "program";
      sync_status: "running" | "previewed" | "succeeded" | "needs_review" | "failed";
      tag_kind:
        | "theme"
        | "equipment"
        | "weight"
        | "body_focus"
        | "muscle_group"
        | "move"
        | "notable_pose"
        | "format"
        | "component"
        | "style"
        | "meditation_theme"
        | "cooldown_theme"
        | "run_type"
        | "location"
        | "keyword"
        | "substitute";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      app_role: ["user", "admin"],
      bulk_op: ["mark_done", "mark_undone"],
      catalog_source: ["seatable", "manual", "apple"],
      comment_status: ["pending", "published", "hidden"],
      difficulty: ["easy", "medium", "hard"],
      modality_kind: ["video", "audio", "meditation"],
      person_role: ["trainer", "guest", "coach"],
      person_status: ["active", "departed"],
      release_kind: ["weekly", "program"],
      sync_status: ["running", "previewed", "succeeded", "needs_review", "failed"],
      tag_kind: [
        "theme",
        "equipment",
        "weight",
        "body_focus",
        "muscle_group",
        "move",
        "notable_pose",
        "format",
        "component",
        "style",
        "meditation_theme",
        "cooldown_theme",
        "run_type",
        "location",
        "keyword",
        "substitute",
      ],
    },
  },
} as const;
