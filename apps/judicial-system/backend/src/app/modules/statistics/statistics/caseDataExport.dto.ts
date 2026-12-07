import { IsEnum, IsNotEmpty, IsObject, IsOptional } from 'class-validator'

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

import { DataGroups } from '@judicial/judicial-system/types'

import { DateFilter } from './types'

export class CaseDataExportDto {
  @IsNotEmpty()
  @IsEnum(DataGroups)
  @ApiProperty({ enum: DataGroups })
  readonly type!: DataGroups

  @IsOptional()
  @IsObject()
  @ApiPropertyOptional({ type: () => DateFilter })
  readonly period?: DateFilter
}
