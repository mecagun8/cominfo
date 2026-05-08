import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || '' });

export const getSheetInsights = async (dataString: string) => {
  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: `You are a data analyst. Analyze the following CSV data and provide 3-4 key insights, trends, or a brief summary in Korean (since the user requested in Korean). 
      Format the response as clear bullet points.
      
      Data:
      ${dataString.slice(0, 5000)} // Limit to 5k chars to avoid token limits`,
    });

    return response.text;
  } catch (error) {
    console.error("Gemini Error:", error);
    return "데이터를 분석하는 중 오류가 발생했습니다.";
  }
};
