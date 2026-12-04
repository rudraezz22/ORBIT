import json

import api


ORION_QUESTION = "What is the maximum flow rate of the Orion-7 pump?"
ORION_QUOTE = (
    "ORION-7 FIELD NOTES. The Orion-7 water pump is manufactured by Halcyon "
    "Systems in Tromso, Norway. It delivers 42 litres per minute at a maximum "
    "head of 35 metres."
)


def evidence(citation, filename, text):
    return {"citation": citation, "filename": filename, "text": text}


def payload(answer, quote, source_id="S1"):
    return json.dumps({
        "answer": answer,
        "evidence": [{"source_id": source_id, "quote": quote}],
    })


def ground(raw, sources, question=""):
    return api._ground_answer_detailed(raw, sources, question)


def orion_sources(text=ORION_QUOTE):
    return {
        "S1": evidence("pasted-text.txt (chunk 1)", "pasted-text.txt", text),
    }


def test_paraphrase_using_the_question_wording_is_accepted():
    answer, cited, status = ground(
        payload(
            "The maximum flow rate of the Orion-7 pump is 42 litres per minute.",
            ORION_QUOTE,
        ),
        orion_sources(),
        ORION_QUESTION,
    )

    assert status == "verified"
    assert "42 litres per minute" in answer
    assert cited == ["pasted-text.txt (chunk 1)"]


def test_paraphrase_with_an_unsupported_number_is_still_rejected():
    answer, cited, status = ground(
        payload(
            "The maximum flow rate of the Orion-7 pump is 99 litres per minute.",
            ORION_QUOTE,
        ),
        orion_sources(),
        ORION_QUESTION,
    )

    assert status == "insufficient"
    assert cited == []
    assert "does not contain enough information" in answer


def test_unsupported_decimal_is_rejected_while_the_real_value_passes():
    text = (
        "The Orion-7 pump weighs 6.4 kilograms. "
        "It requires a 24 volt DC power supply."
    )
    sources = {"S1": evidence("pasted-text.txt (chunk 1)", "pasted-text.txt", text)}

    _, _, status = ground(
        payload("The Orion-7 pump weighs 6.4 kilograms.", text),
        sources,
        "How much does the Orion-7 pump weigh?",
    )
    assert status == "verified"

    _, _, status = ground(
        payload("The Orion-7 pump weighs 6.5 kilograms.", text),
        sources,
        "How much does the Orion-7 pump weigh?",
    )
    assert status == "insufficient"


def test_a_name_number_does_not_require_the_name_in_the_quote():
    answer, cited, status = ground(
        payload(
            "The Orion-7 pump delivers 42 litres per minute.",
            "It delivers 42 litres per minute at a maximum head of 35 metres.",
        ),
        orion_sources(),
        ORION_QUESTION,
    )

    assert status == "verified"
    assert "42 litres per minute" in answer
    assert cited == ["pasted-text.txt (chunk 1)"]


def test_inflected_verb_forms_match_their_quote():
    quote = (
        "Halcyon Systems recommends servicing the Orion-7 pump every 500 "
        "operating hours."
    )
    sources = {"S1": evidence("pasted-text.txt (chunk 1)", "pasted-text.txt", quote)}

    answer, cited, status = ground(
        payload(
            "The Orion-7 pump should be serviced every 500 operating hours.",
            quote,
        ),
        sources,
        "How often should the Orion-7 pump be serviced?",
    )

    assert status == "verified"
    assert "500 operating hours" in answer
    assert cited == ["pasted-text.txt (chunk 1)"]


def test_derived_noun_matches_its_verb_and_source_attribution_is_ignored():
    quote = (
        "Halcyon Systems recommends servicing the Orion-7 pump every 500 "
        "operating hours."
    )
    sources = {"S1": evidence("pasted-text.txt (chunk 1)", "pasted-text.txt", quote)}

    answer, cited, status = ground(
        payload(
            "The Orion-7 pump should be serviced every 500 operating hours "
            "according to Halcyon Systems recommendations.",
            quote,
        ),
        sources,
        "How often should the Orion-7 pump be serviced?",
    )

    assert status == "verified"
    assert "500 operating hours" in answer
    assert cited == ["pasted-text.txt (chunk 1)"]


def test_inflected_wording_does_not_excuse_a_wrong_number():
    quote = (
        "Halcyon Systems recommends servicing the Orion-7 pump every 500 "
        "operating hours."
    )
    sources = {"S1": evidence("pasted-text.txt (chunk 1)", "pasted-text.txt", quote)}

    _, cited, status = ground(
        payload(
            "The Orion-7 pump should be serviced every 900 operating hours.",
            quote,
        ),
        sources,
        "How often should the Orion-7 pump be serviced?",
    )

    assert status == "insufficient"
    assert cited == []


def test_stemming_folds_only_inflections():
    assert api._grounding_stem("recommends") == api._grounding_stem("recommended")
    assert api._grounding_stem("recommends") == api._grounding_stem("recommend")
    assert api._grounding_stem("servicing") == api._grounding_stem("service")
    assert api._grounding_stem("delivered") == api._grounding_stem("delivers")
    assert api._grounding_stem("increases") == api._grounding_stem("increasing")
    assert api._grounding_stem("increases") != api._grounding_stem("decreases")
    assert api._grounding_stem("metres") == api._grounding_stem("metre")
    assert api._grounding_stem("recommendations") == api._grounding_stem("recommends")
    assert api._grounding_stem("recommendation") == api._grounding_stem("recommend")


def test_question_words_alone_cannot_verify_an_unsupported_claim():
    _, cited, status = ground(
        payload(
            "The Orion-7 pump is solar powered.",
            "The Orion-7 water pump is manufactured by Halcyon Systems.",
        ),
        {"S1": evidence("pasted-text.txt (chunk 1)", "pasted-text.txt", "The Orion-7 water pump is manufactured by Halcyon Systems.")},
        "Is the Orion-7 pump solar powered?",
    )

    assert status == "insufficient"
    assert cited == []


def test_question_words_with_a_quoted_figure_still_pass():
    answer, cited, status = ground(
        payload(
            "The maximum flow rate of the Orion-7 pump is 42 litres per minute.",
            ORION_QUOTE,
        ),
        orion_sources(),
        ORION_QUESTION,
    )

    assert status == "verified"
    assert cited == ["pasted-text.txt (chunk 1)"]
    assert "42 litres per minute" in answer


def test_new_vocabulary_outside_the_question_is_rejected():
    _, cited, status = ground(
        payload(
            "The compressor warranty covers labour for seven years.",
            ORION_QUOTE,
        ),
        orion_sources(),
        ORION_QUESTION,
    )

    assert status == "insufficient"
    assert cited == []


def test_a_claim_naming_an_unregistered_document_is_still_rejected():
    sources = {
        "S1": evidence(
            "physics.txt (chunk 1)",
            "physics.txt",
            "Newton's second law states that force equals mass multiplied by acceleration.",
        ),
    }

    _, cited, status = ground(
        payload(
            "Motion.txt: Newton's second law states that force equals mass multiplied by acceleration.",
            "Newton's second law states that force equals mass multiplied by acceleration.",
        ),
        sources,
    )

    assert status == "insufficient"
    assert cited == []


def test_trailing_whitespace_does_not_produce_a_stray_space_before_period():
    answer, _, status = ground(
        payload("The answer is blue.   ", "The answer is blue."),
        {"S1": evidence("guide.txt", "guide.txt", "The answer is blue.")},
    )

    assert status == "verified"
    assert answer == "The answer is blue. [guide.txt]"
    assert " ." not in answer


def test_verbatim_quote_claim_is_still_accepted():
    sources = {"S1": evidence("guide.txt", "guide.txt", "The answer is blue.")}

    answer, cited, status = ground(payload("The answer is blue.", "The answer is blue."), sources)

    assert status == "verified"
    assert answer == "The answer is blue. [guide.txt]"
    assert cited == ["guide.txt"]
