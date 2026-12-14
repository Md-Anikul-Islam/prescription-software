import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class DoctorsService {
  constructor(private readonly prisma: PrismaService) {}

  async getPadLayout(doctorId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: doctorId },
      select: { padLayout: true },
    });
    return { padLayout: user?.padLayout ?? null };
  }

  async putPadLayout(doctorId: string, padLayout: unknown) {
    const user = await this.prisma.user.update({
      where: { id: doctorId },
      data: { padLayout: padLayout as object },
      select: { padLayout: true },
    });
    return { padLayout: user.padLayout };
  }
}
