import { Type } from "class-transformer";
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from "class-validator";

export class UpdateRankingDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  boostScore?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  searchRank?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class BulkRankItemDto {
  @IsUUID()
  id!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  boostScore?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  searchRank?: number;
}

export class BulkRankingDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => BulkRankItemDto)
  items!: BulkRankItemDto[];
}

export class SearchQueryDto {
  @IsOptional()
  @IsString()
  q?: string;

  @IsOptional()
  @IsString()
  system?: string;

  /** Clinical discipline for favorite boost (doctor JWT). */
  @IsOptional()
  @IsString()
  discipline?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number;
}

export class DoctorPrefsDto {
  @IsOptional()
  @IsString()
  discipline?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  favorites?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  recent?: string[];

  @IsOptional()
  @IsObject()
  lastUsed?: Record<string, unknown>;
}

export class DgdaSyncQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number;

  /** official = live DGDA CSV export (default); pack = local dgda-drugs.js */
  @IsOptional()
  @IsIn(["official", "pack"])
  source?: "official" | "pack";
}

export class FacetsQueryDto {
  @IsIn(["brand", "generic", "company"])
  field!: "brand" | "generic" | "company";

  @IsOptional()
  @IsString()
  q?: string;

  @IsOptional()
  @IsString()
  brand?: string;

  @IsOptional()
  @IsString()
  generic?: string;

  @IsOptional()
  @IsString()
  company?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  take?: number;
}
