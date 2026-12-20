import Link from "next/link";
import Image from "next/image";
import { ArrowRight } from "lucide-react";
import { Button } from "~/components/ui/button";

const Hero = () => {
    return (
        <section className="bg-primary text-primary-foreground relative flex h-[45vh] items-center justify-center overflow-hidden pt-16">
            <div className="z-10 container mx-auto px-4 text-center">
                <h1 className="mb-4 text-4xl font-bold md:text-6xl">
                    CS UIL 2025-2026
                </h1>
                <p className="mx-auto mb-8 max-w-3xl text-xl md:text-2xl">
                    Compete, learn, and excel in computer science competitions
                </p>
                <Button
                    asChild
                    expandIcon={ArrowRight}
                    className="bg-highlight text-highlight-foreground hover:bg-highlight/90 h-auto rounded-lg px-8 py-3 text-base shadow-md"
                >
                    <Link href="/resources">View Resources</Link>
                </Button>
            </div>
        </section>
    );
};

export default Hero;
