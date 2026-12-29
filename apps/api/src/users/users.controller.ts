import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Role, User } from "@prisma/client";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { CreateUserDto, UpdateUserDto } from "./dto/create-user.dto";
import { ListUsersDto } from "./dto/list-users.dto";
import { RealtimeService } from "../realtime/realtime.service";
import { UsersService } from "./users.service";
import { PrismaService } from "../prisma/prisma.service";
import { assertFeature } from "../org/feature-locks";
import { loadEffectiveOrgControls } from "../org/org.module";

@Controller("users")
@UseGuards(JwtAuthGuard, RolesGuard)
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly realtime: RealtimeService,
    private readonly prisma: PrismaService,
  ) {}

  private async assertDoctorAssistants(user: User) {
    if (user.role !== Role.DOCTOR) return;
    assertFeature(await loadEffectiveOrgControls(this.prisma, user), "assistants", "Assistant management is locked by Super Admin or your clinic plan");
  }

  @Get()
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR)
  async list(@Req() req: { user: User }, @Query() query: ListUsersDto) {
    const page = await this.users.list(req.user, query);
    const items = page.items as ((typeof page.items)[number] & { id: string })[];
    const online = await this.realtime.online(items.map((u) => u.id));
    return { ...page, items: items.map((u) => ({ ...u, online: online.has(u.id) })) };
  }

  @Post()
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR)
  async create(@Req() req: { user: User }, @Body() dto: CreateUserDto) {
    await this.assertDoctorAssistants(req.user);
    return this.users.create(req.user, dto);
  }

  @Patch(":id")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR)
  async update(@Req() req: { user: User }, @Param("id") id: string, @Body() dto: UpdateUserDto) {
    await this.assertDoctorAssistants(req.user);
    return this.users.update(req.user, id, dto);
  }
}
