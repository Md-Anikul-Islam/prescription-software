import { Controller, Get, Module, NotFoundException, Param, Query, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { PrismaService } from "../prisma/prisma.service";

const ATTRIBUTION =
  "BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International";

@Controller("anatomy")
@UseGuards(JwtAuthGuard, RolesGuard)
class AnatomyController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("summary")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR)
  async summary() {
    const [meshCount, structureCount] = await Promise.all([
      this.prisma.anatomyMesh.count(),
      this.prisma.anatomyStructure.count(),
    ]);
    return {
      source: "BodyParts3D 4.0",
      license: "CC BY 4.0",
      attribution: ATTRIBUTION,
      meshCount,
      structureCount,
    };
  }

  @Get("structures")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR)
  async structures(
    @Query("q") q?: string,
    @Query("kit") kit?: string,
    @Query("system") system?: string,
    @Query("tree") tree?: string,
    @Query("take") take?: string
  ) {
    const limit = Math.min(Math.max(Number(take) || 40, 1), 200);
    const query = (q || "").trim();
    return this.prisma.anatomyStructure.findMany({
      where: {
        ...(query
          ? {
              OR: [
                { name: { contains: query, mode: "insensitive" } },
                { conceptId: { contains: query, mode: "insensitive" } },
              ],
            }
          : {}),
        ...(kit ? { kits: { has: kit } } : {}),
        ...(system ? { system } : {}),
        ...(tree ? { tree } : {}),
      },
      orderBy: { name: "asc" },
      take: limit,
    });
  }

  @Get("structures/:id")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR)
  async structure(@Param("id") id: string) {
    const row = await this.prisma.anatomyStructure.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("Anatomy structure not found");
    const meshes = await this.prisma.anatomyMesh.findMany({
      where: { id: { in: row.elementIds } },
    });
    return { ...row, meshes };
  }
}

@Module({ controllers: [AnatomyController] })
export class AnatomyModule {}
