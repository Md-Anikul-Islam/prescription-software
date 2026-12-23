import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Module,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Prisma, Role, User } from "@prisma/client";
import { IsIn, IsInt, IsObject, IsOptional, IsUUID, Min } from "class-validator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { VISIT_TYPES } from "./queue-rules";
import { QUEUE_STATUSES, QueueService } from "./queue.service";

class CreateQueueDto {
  @IsUUID() chamberId!: string;
  @IsUUID() patientId!: string;
  @IsOptional() @IsInt() @Min(0) feeBdt?: number;
  @IsOptional() @IsObject() vitalsJson?: Prisma.InputJsonObject;
  @IsOptional() @IsIn([...VISIT_TYPES]) visitType?: string;
}

class UpdateQueueDto {
  @IsOptional()
  @IsIn([...QUEUE_STATUSES, "called", "in_consult", "completed", "finished"])
  status?: string;
  @IsOptional() @IsInt() @Min(0) feeBdt?: number;
  @IsOptional() @IsObject() vitalsJson?: Prisma.InputJsonObject;
  @IsOptional() @IsIn([...VISIT_TYPES]) visitType?: string;
}

class CallQueueDto {
  @IsUUID() chamberId!: string;
  @IsOptional() @IsUUID() id?: string;
  @IsOptional() @IsIn([...VISIT_TYPES]) visitType?: string;
  /** Who the caller sees in the room (null = nobody). Leave out to skip the check. */
  @IsOptional() @IsUUID() currentId?: string | null;
}

class MoveQueueDto {
  @IsOptional() @IsUUID() beforeId?: string;
  @IsOptional() @IsUUID() afterId?: string;
  @IsOptional() @IsIn([...VISIT_TYPES]) visitType?: string;
}

class SaveSetupDto {
  @IsUUID() chamberId!: string;
  @IsObject() config!: Record<string, unknown>;
}

class ChamberDto {
  @IsUUID() chamberId!: string;
}

function chamber(id?: string): string {
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    throw new BadRequestException("chamberId query parameter is required");
  }
  return id;
}

type Authed = { user: User };

@Controller("queue")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR, Role.ASSISTANT)
class QueueController {
  constructor(private readonly queue: QueueService) {}

  @Get()
  list(@Req() req: Authed, @Query("chamberId") chamberId?: string) {
    return this.queue.list(req.user, chamber(chamberId));
  }

  @Get("board")
  board(@Req() req: Authed, @Query("chamberId") chamberId?: string) {
    return this.queue.board(req.user, chamber(chamberId));
  }

  @Get("setup")
  setup(@Req() req: Authed, @Query("chamberId") chamberId?: string) {
    return this.queue.getSetup(req.user, chamber(chamberId));
  }

  @Put("setup")
  saveSetup(@Req() req: Authed, @Body() dto: SaveSetupDto) {
    return this.queue.saveSetup(req.user, dto.chamberId, dto.config);
  }

  @Post("setup/new-link")
  newLink(@Req() req: Authed, @Body() dto: ChamberDto) {
    return this.queue.renewScreenKey(req.user, dto.chamberId);
  }

  @Post()
  create(@Req() req: Authed, @Body() dto: CreateQueueDto) {
    return this.queue.create(req.user, dto);
  }

  @Post("call")
  call(@Req() req: Authed, @Body() dto: CallQueueDto) {
    return this.queue.call(req.user, dto);
  }

  @Post(":id/move")
  move(@Req() req: Authed, @Param("id") id: string, @Body() dto: MoveQueueDto) {
    return this.queue.move(req.user, id, dto);
  }

  @Patch(":id")
  update(@Req() req: Authed, @Param("id") id: string, @Body() body: UpdateQueueDto) {
    return this.queue.update(req.user, id, body);
  }
}

/** The waiting-room screen. No login: the key in the link is the permission, and it only reads. */
@Controller("queue-screen")
class QueueScreenController {
  constructor(private readonly queue: QueueService) {}

  @Get(":key")
  screen(@Param("key") key: string) {
    return this.queue.screen(key);
  }

  @Get(":key/setup")
  setup(@Param("key") key: string) {
    return this.queue.screenSetup(key);
  }
}

@Module({ controllers: [QueueController, QueueScreenController], providers: [QueueService], exports: [QueueService] })
export class QueueModule {}
