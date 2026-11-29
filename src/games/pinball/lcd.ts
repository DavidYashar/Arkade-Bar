import { drawLcdBacklight, drawLcdDigits, lcdInk } from "@/arcade/lcd";

export const LCD_WIDTH = 960;
export const LCD_HEIGHT = 416;

export function drawPinballLcd(ctx: CanvasRenderingContext2D, score: number, balls: number) {
  drawLcdBacklight(ctx, LCD_WIDTH, LCD_HEIGHT);
  ctx.fillStyle = "rgba(43, 31, 11, 0.43)";
  ctx.fillRect(58, 224, 844, 2);

  ctx.fillStyle = lcdInk;
  ctx.font = "bold 54px monospace";
  ctx.fillText("SCORE", 66, 153);
  ctx.font = "bold 43px monospace";
  ctx.fillText("BALLS", 66, 328);

  drawLcdDigits(ctx, score, 62, 8, 126);
  drawLcdDigits(ctx, balls, 252, 1, 110, 433, balls <= 1 ? "#661f16" : lcdInk);
}
